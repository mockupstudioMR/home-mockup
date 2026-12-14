/**
 * Materials of a library piece (steps 2 and 6 of the layer algorithm). A library piece is an AI photograph taken in
 * soft, even studio light: every material comes out with the same matte, low-contrast look, which is what makes a
 * placed piece read as artificial. The 3D room knows what each part of the piece is made of (its materials are tagged,
 * renderGuide's material pass: Guide.materials, lined up with the piece by its outline), so each part answers the
 * room's light the way that material does:
 *   velvet   a sheen towards its grazing edges, its faces a little deeper
 *   leather  a soft highlight where the light glances off it
 *   metal    a tight bright highlight
 *   wood     its grain brought out, a faint sheen
 *   linen, bouclé  their weave brought out (bouclé more)
 *   paint    a faint highlight
 * and every part facing down catches a little of the floor's colour (light bounced off the floor). Only the
 * upholstery takes the person's colours: never a part the 3D room says is wood, metal, paint or glass.
 */
import type { Rgba } from "../wallScenes/layers";

export const MATERIAL_KINDS = ["paint", "wood", "metal", "velvet", "leather", "linen", "boucle", "glass", "other", "stone", "rug"] as const;
export type MaterialKind = (typeof MATERIAL_KINDS)[number];
const HARD = new Set<number>(["paint", "wood", "metal", "glass", "stone"].map((k) => MATERIAL_KINDS.indexOf(k as MaterialKind)));

/** How a material answers light: sheen at grazing angles, a highlight (strength, tightness), texture (local contrast ×), facing darker. */
export type Response = { sheen: number; spec: number; shine: number; texture: number; deep: number };
export const RESPONSE: Record<MaterialKind, Response> = {
  velvet: { sheen: 0.3, spec: 0, shine: 1, texture: 1.15, deep: 0.1 },
  leather: { sheen: 0, spec: 0.2, shine: 24, texture: 1.12, deep: 0.03 },
  metal: { sheen: 0, spec: 0.45, shine: 60, texture: 1, deep: 0 },
  wood: { sheen: 0, spec: 0.06, shine: 14, texture: 1.35, deep: 0 },
  linen: { sheen: 0.04, spec: 0, shine: 1, texture: 1.3, deep: 0 },
  boucle: { sheen: 0, spec: 0, shine: 1, texture: 1.45, deep: 0.02 },
  paint: { sheen: 0, spec: 0.05, shine: 18, texture: 1.05, deep: 0 },
  glass: { sheen: 0, spec: 0, shine: 1, texture: 1, deep: 0 },
  other: { sheen: 0, spec: 0, shine: 1, texture: 1.1, deep: 0 },
  stone: { sheen: 0, spec: 0.08, shine: 20, texture: 1.1, deep: 0 },
  rug: { sheen: 0, spec: 0, shine: 1, texture: 1.25, deep: 0.04 },
};

/** Step 2: the piece's upholstery: near-grey fabric (the library photographs it light grey), never a hard part. */
export function upholsteryMask(colour: Rgba, alpha: Float32Array, materials?: ArrayLike<number>): Float32Array {
  const out = new Float32Array(alpha.length), d = colour.data;
  for (let p = 0; p < alpha.length; p++) {
    if (alpha[p] < 0.5 || (materials && HARD.has(materials[p]))) continue;
    const r = d[p * 4], g = d[p * 4 + 1], b = d[p * 4 + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx > 70 && (mx - mn) / mx < 0.16) out[p] = 1;
  }
  return out;
}

export type MaterialLight = {
  /** The room's surface directions (Guide.normals), and its main light as the camera sees it (Guide.light). */
  normals?: ArrayLike<number>; light?: readonly [number, number, number];
  /** The floor's colour: what a part facing down catches of it. */
  floor?: readonly [number, number, number];
};

/** Step 6: each part of the piece answers the room's light as its material does (see above). Pure colour. */
export function materialLook(colour: Rgba, alpha: Float32Array, materials: ArrayLike<number>, l: MaterialLight = {}): Rgba {
  const { width: W, height: H } = colour, d = colour.data;
  const out: Rgba = { data: new Uint8ClampedArray(d), width: W, height: H };
  const R = 2;
  const L = l.light, hv = L ? (() => { const x = L[0], y = L[1], z = L[2] + 1, n = Math.hypot(x, y, z) || 1; return [x / n, y / n, z / n]; })() : null;
  for (let p = 0; p < alpha.length; p++) {
    if (alpha[p] < 0.5) continue;
    const k = materials[p], kind = MATERIAL_KINDS[k] ?? "other", r = RESPONSE[kind];
    const x = p % W, y = (p - x) / W;
    // texture: away from the mean of the same material round it (its grain or weave), never across another part
    let sr = 0, sg = 0, sb = 0, n = 0;
    if (r.texture !== 1) {
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        const u = x + dx, v = y + dy;
        if (u < 0 || v < 0 || u >= W || v >= H) continue;
        const q = v * W + u;
        if (alpha[q] < 0.5 || materials[q] !== k) continue;
        sr += d[q * 4]; sg += d[q * 4 + 1]; sb += d[q * 4 + 2]; n++;
      }
    }
    const mean = n ? [sr / n, sg / n, sb / n] : null;
    let nx = 0, ny = 0, nz = 1, lit = 0, spec = 0;
    if (l.normals) {
      nx = l.normals[p * 3]; ny = l.normals[p * 3 + 1]; nz = l.normals[p * 3 + 2];
      const nn = Math.hypot(nx, ny, nz);
      if (nn > 0.5) { nx /= nn; ny /= nn; nz /= nn; } else { nx = 0; ny = 0; nz = 1; }
      if (L && hv) { lit = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]); spec = lit > 0 ? Math.pow(Math.max(0, nx * hv[0] + ny * hv[1] + nz * hv[2]), r.shine) : 0; }
    }
    const graze = Math.pow(1 - Math.max(0, nz), 2), down = Math.max(0, -ny);
    for (let c = 0; c < 3; c++) {
      let v = d[p * 4 + c];
      if (mean) v = mean[c] + (v - mean[c]) * r.texture;
      if (l.normals) {
        v *= 1 - r.deep * nz * nz;
        v += (255 - v) * r.sheen * graze;
        v += 255 * r.spec * spec;
        if (l.floor) v += (l.floor[c] - v) * 0.12 * down;
      }
      out.data[p * 4 + c] = v;
    }
  }
  return out;
}
