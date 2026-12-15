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
 * upholstery (and grey-photographed paint) takes the person's colours: never a part the 3D room says is wood, metal, stone or glass.
 */
import type { Rgba } from "../wallScenes/layers";

export const MATERIAL_KINDS = ["paint", "wood", "metal", "velvet", "leather", "linen", "boucle", "glass", "other", "stone", "rug"] as const;
export type MaterialKind = (typeof MATERIAL_KINDS)[number];
// painted parts are photographed grey like the fabric (a sofa's plinth) and are dyed with it; wood, metal, stone and
// glass keep their own colour
const HARD = new Set<number>(["wood", "metal", "glass", "stone"].map((k) => MATERIAL_KINDS.indexOf(k as MaterialKind)));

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

const FABRIC = new Set<number>(["velvet", "leather", "linen", "boucle", "rug"].map((k) => MATERIAL_KINDS.indexOf(k as MaterialKind)));
/** How far each fabric's own light and shade reach when dyed (1 = as photographed; velvet's pile is the deepest). */
const DEPTH: Partial<Record<MaterialKind, number>> = { velvet: 1.9, leather: 1.6, boucle: 1.4, linen: 1.3, rug: 1.2 };

/** A box blur, radius r, twice. */
function soften(m: Float32Array, W: number, H: number, r: number): Float32Array {
  let a = m;
  for (let pass = 0; pass < 2; pass++) {
    const t = new Float32Array(a.length), o = new Float32Array(a.length);
    for (let y = 0; y < H; y++) { let s = 0; for (let x = -r; x < W + r; x++) { if (x + r < W && x + r >= 0) s += a[y * W + x + r]; if (x - r - 1 >= 0 && x - r - 1 < W) s -= a[y * W + x - r - 1]; if (x >= 0 && x < W) t[y * W + x] = s / (2 * r + 1); } }
    for (let x = 0; x < W; x++) { let s = 0; for (let y = -r; y < H + r; y++) { if (y + r < H && y + r >= 0) s += t[(y + r) * W + x]; if (y - r - 1 >= 0 && y - r - 1 < H) s -= t[(y - r - 1) * W + x]; if (y >= 0 && y < H) o[y * W + x] = s / (2 * r + 1); } }
    a = o;
  }
  return a;
}

/**
 * Step 2, with the 3D room's materials: a library piece's upholstery (photographed light grey) dyed the way dyed
 * fabric looks, not one flat colour at every brightness: its own light and shade reach as far as the fabric's (velvet
 * deep, linen gentle), its shadows richer in colour and its lit parts paler; its seams and piping (dark, so never
 * "grey fabric") dyed too, darker, instead of staying as black lines. Wood, metal, paint, stone and glass keep their own.
 */
export function dyeMaterial(colour: Rgba, alpha: Float32Array, hex: string, materials: ArrayLike<number>): Rgba {
  const { width: W, height: H, data: d } = colour;
  const fabric = upholsteryMask(colour, alpha, materials);
  // seams and piping: dark lines between the fabric (most of their neighbours fabric), never a dark leg or frame
  const grey = Float32Array.from(fabric);
  for (let p = 0; p < alpha.length; p++) {
    if (fabric[p] || alpha[p] < 0.5 || !FABRIC.has(materials[p])) continue;
    const i = p * 4, x = p % W;
    if (Math.max(d[i], d[i + 1], d[i + 2]) > 70 || x < 1 || x >= W - 1 || p < W || p >= alpha.length - W) continue;
    let k = 0;
    for (const q of [p - W - 1, p - W, p - W + 1, p - 1, p + 1, p + W - 1, p + W, p + W + 1]) if (grey[q]) k++;
    if (k >= 5) fabric[p] = 1;
  }
  const L = new Float32Array(alpha.length), ls: number[] = [];
  for (let p = 0; p < alpha.length; p++) if (fabric[p]) { const i = p * 4; L[p] = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114; if (p % 3 === 0) ls.push(L[p]); }
  ls.sort((a, b) => a - b);
  const ref = Math.max(1, ls.length ? ls[ls.length >> 1] : 128);
  const r6 = Math.max(2, Math.round(Math.min(W, H) * 0.004));
  const num = soften(L.map((v, p) => (fabric[p] ? v : 0)), W, H, r6), den = soften(fabric, W, H, r6);
  const n = parseInt(hex.replace("#", "").slice(0, 6), 16), tint = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const tl = Math.max(20, tint[0] * 0.299 + tint[1] * 0.587 + tint[2] * 0.114);
  const out: Rgba = { data: new Uint8ClampedArray(d), width: W, height: H };
  for (let p = 0; p < alpha.length; p++) {
    const i = p * 4;
    if (alpha[p] < 0.5) { out.data[i] = out.data[i + 1] = out.data[i + 2] = 0; out.data[i + 3] = 255; continue; }
    if (!fabric[p]) continue;
    const k = DEPTH[MATERIAL_KINDS[materials[p]] ?? "other"] ?? 1.5;
    const mean = den[p] > 0.01 ? num[p] / den[p] : L[p];
    // the weave (what the local mean leaves out) within ±40: a dark seam is far below the fabric round it, and all of
    // that difference came out black instead of a darker line of the dye
    const shade = Math.max(0.3, Math.min(1.6, 1 + (mean / ref - 1) * k)), weave = Math.max(-40, Math.min(40, (L[p] - mean) * (0.6 + tl / 255)));
    const c = tint.map((t) => t * shade);
    const lum = c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114;
    // in shade richer in colour, in light paler (towards its own brightness)
    const sat = shade < 1 ? 1 + 0.35 * (1 - shade) : 1 - 0.3 * Math.min(1, shade - 1);
    for (let ch = 0; ch < 3; ch++) out.data[i + ch] = lum + (c[ch] - lum) * sat + weave * (tint[ch] / tl);
  }
  return out;
}

/** A material's real texture (public/materials, CC0 scans): how big one repeat is and how strongly it shows. */
export type DetailMap = { img: Rgba; metres: number; relief: number; tone: number };
export const DETAIL_FILES: Partial<Record<MaterialKind, { file: string; metres: number; relief: number; tone: number }>> = {
  velvet: { file: "velvet", metres: 0.35, relief: 0.22, tone: 0.45 },
  linen: { file: "linen", metres: 0.3, relief: 0.35, tone: 0.8 },
  boucle: { file: "boucle", metres: 0.22, relief: 0.6, tone: 0 },
  leather: { file: "leather", metres: 0.45, relief: 0.3, tone: 0 },
  rug: { file: "jute", metres: 0.4, relief: 0.45, tone: 0.35 },
  wood: { file: "wood", metres: 1, relief: 0.12, tone: 0.55 },
  stone: { file: "stone", metres: 0.8, relief: 0.1, tone: 0.45 },
};

/**
 * Step 6: each material's real texture laid on the piece at its real size, from where each pixel is in the room
 * (Guide.positions, metres): projected from the side the surface faces (its direction worked out from its neighbours'
 * places), so a sofa's front, seat and arm each take the weave the right way. The scan's relief catches the room's
 * light (`light`, as the camera sees it), its tone varies the colour's brightness. Colour-free: the dye stays.
 */
export function materialDetail(colour: Rgba, alpha: Float32Array, materials: ArrayLike<number>, positions: ArrayLike<number>, maps: Partial<Record<MaterialKind, DetailMap>>, light: readonly [number, number, number] = [0, 0.3, 0.95]): Rgba {
  const { width: W, height: H } = colour;
  const out: Rgba = { data: new Uint8ClampedArray(colour.data), width: W, height: H };
  const P = (q: number, c: number) => positions[q * 3 + c];
  const sample = (m: Rgba, u: number, v: number, c: number) => {
    const x = ((u % 1) + 1) % 1 * m.width, y = ((v % 1) + 1) % 1 * m.height;
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, x1 = (x0 + 1) % m.width, y1 = (y0 + 1) % m.height;
    const a = (xx: number, yy: number) => m.data[(yy * m.width + xx) * 4 + c];
    return (a(x0, y0) * (1 - fx) + a(x1, y0) * fx) * (1 - fy) + (a(x0, y1) * (1 - fx) + a(x1, y1) * fx) * fy;
  };
  for (let p = 0; p < alpha.length; p++) {
    if (alpha[p] < 0.5) continue;
    const kind = MATERIAL_KINDS[materials[p]], map = kind && maps[kind];
    if (!map || Number.isNaN(P(p, 0))) continue;
    const x = p % W, y = (p - x) / W;
    const qx = x + 1 < W ? p + 1 : p - 1, qy = y + 1 < H ? p + W : p - W;
    if (Number.isNaN(P(qx, 0)) || Number.isNaN(P(qy, 0)) || materials[qx] !== materials[p] || materials[qy] !== materials[p]) continue;
    // the surface's direction in the room, from its neighbours' places; the scan projected along its main axis
    const ax = P(qx, 0) - P(p, 0), ay = P(qx, 1) - P(p, 1), az = P(qx, 2) - P(p, 2), bx = P(qy, 0) - P(p, 0), by = P(qy, 1) - P(p, 1), bz = P(qy, 2) - P(p, 2);
    const nx = Math.abs(ay * bz - az * by), ny = Math.abs(az * bx - ax * bz), nz = Math.abs(ax * by - ay * bx);
    const s = 1 / map.metres, X = P(p, 0) * s, Y = P(p, 1) * s, Z = P(p, 2) * s;
    const [u, v] = nx >= ny && nx >= nz ? [Z, Y] : ny >= nz ? [X, Z] : [X, Y];
    const rx = sample(map.img, u, v, 0) / 127.5 - 1, ry = sample(map.img, u, v, 1) / 127.5 - 1, tone = sample(map.img, u, v, 2) / 128 - 1;
    const k = Math.max(0.6, Math.min(1.5, 1 + map.relief * (rx * light[0] + ry * light[1]) + map.tone * tone));
    for (let c = 0; c < 3; c++) out.data[p * 4 + c] = colour.data[p * 4 + c] * k;
  }
  return out;
}

/** The detail maps, loaded once (browser): null where one can't be read. */
let detailMaps: Promise<Partial<Record<MaterialKind, DetailMap>>> | null = null;
export function loadDetailMaps(url: (file: string) => string): Promise<Partial<Record<MaterialKind, DetailMap>>> {
  detailMaps ??= (async () => {
    const out: Partial<Record<MaterialKind, DetailMap>> = {};
    await Promise.all(Object.entries(DETAIL_FILES).map(async ([kind, f]) => {
      try {
        const im = await new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => ok(i); i.onerror = no; i.src = url(`materials/${f!.file}.jpg`); });
        const c = document.createElement("canvas"); c.width = im.width; c.height = im.height;
        const g = c.getContext("2d")!; g.drawImage(im, 0, 0);
        out[kind as MaterialKind] = { img: { data: g.getImageData(0, 0, im.width, im.height).data, width: im.width, height: im.height }, metres: f!.metres, relief: f!.relief, tone: f!.tone };
      } catch { /* that material keeps the photo's own texture */ }
    }));
    return out;
  })();
  return detailMaps;
}
