/**
 * Material-aware light for library pieces (phase 3 of docs/rendering-engine-plan.md), pure functions on pixels so
 * they run in the browser and in tests alike.
 *
 * The 3D room knows every piece's shape and what each part is made of (scene.ts tags its materials). One surface pass
 * per wall (scene.ts renderSurfacePass) gives, at the wall's own camera, each pixel's surface direction (normal) and
 * material. A library piece is stretched onto that same outline (placePiece), so its pixels line up with the 3D
 * piece's: the light can follow the surface (a seat facing up lit by the window, a side in shade), velvet can sheen at
 * its grazing edges, leather and metal catch a highlight, and wood keeps its grain crisp. Nothing is stored per
 * library piece: it is all worked out per wall (scene-dependent), so changing the light or moving a piece redoes it.
 *
 * The library's pictures are photographed in soft daylight from the upper left (reference.ts), so their own shading
 * is kept and only the difference to the room's light is applied (no double lighting): the ratio of the room's light
 * to the library's light on that surface, kept within a modest range.
 */
import type { Rgba } from "../wallScenes/layers";

export type MaterialKind = "none" | "paint" | "fabric" | "velvet" | "leather" | "wood" | "metal" | "glass";
/** Codes of the surface pass's material image (0 = nothing / unknown). */
export const MATERIAL_KINDS: MaterialKind[] = ["none", "paint", "fabric", "velvet", "leather", "wood", "metal", "glass"];

/** A direction in the camera's frame: x right, y up, z towards the viewer. */
export type Dir = [number, number, number];
const norm = (v: Dir): Dir => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/** The light the library's pictures are made in: soft daylight from the upper left, a little in front. */
export const LIBRARY_LIGHT: Dir = norm([-0.55, 0.65, 0.55]);
/** How much of a surface's light is soft fill (sky, bounce) rather than its main light, in the library and the room. */
const AMBIENT = 0.55;
/** The light the room may add or take on a surface, against the library's: within 0.75–1.3. */
const RANGE: [number, number] = [0.75, 1.3];

/** The surface pass at one wall: per pixel its normal (3 numbers, −1…1) and material code (MATERIAL_KINDS). */
export type SurfacePass = { normal: Float32Array; material: Uint8Array; width: number; height: number };

const lambert = (n: Dir | number[], l: Dir) => AMBIENT + (1 - AMBIENT) * Math.max(0, n[0] * l[0] + n[1] * l[1] + n[2] * l[2]);

/**
 * A placed piece lit by the room by its surfaces and materials. `alpha` where the piece is; `mine(p)` whether the
 * surface pass's pixel p is this piece (the 3D room's id render), only there the pass is trusted; `light` the room's
 * main light (the sun through the window, else the room's key light), in the camera's frame.
 *  - light by surface: × (room light / library light) on that normal, smoothed over a few pixels;
 *  - velvet: lighter towards its grazing edges (its pile catches the light), a little deeper face-on;
 *  - leather, metal, wood: a highlight where the surface turns towards the light and the camera (leather soft and
 *    broad, metal small and bright, wood faint), wood and fabric their texture a little crisper.
 */
export function shadeBySurface(colour: Rgba, alpha: Float32Array, pass: SurfacePass, mine: (p: number) => boolean, light: Dir): Rgba {
  const { width: W, height: H } = colour;
  const out: Rgba = { data: new Uint8ClampedArray(colour.data), width: W, height: H };
  if (pass.width !== W || pass.height !== H) return out;
  const L = norm(light), V: Dir = [0, 0, 1], Hv = norm([L[0] + V[0], L[1] + V[1], L[2] + V[2]]);
  // the light ratio per pixel, then smoothed (a 3D piece's faces are flat: no hard facets on a soft cushion)
  const k = new Float32Array(W * H).fill(1), use = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) {
    if (alpha[p] < 0.5 || !mine(p) || !pass.material[p]) continue;
    const n = [pass.normal[p * 3], pass.normal[p * 3 + 1], pass.normal[p * 3 + 2]];
    k[p] = Math.min(RANGE[1], Math.max(RANGE[0], lambert(n, L) / lambert(n, LIBRARY_LIGHT)));
    use[p] = 1;
  }
  const ks = smoothWithin(k, use, W, H, Math.max(1, Math.round(W * 0.003)));
  const lumOf = (i: number) => out.data[i] * 0.299 + out.data[i + 1] * 0.587 + out.data[i + 2] * 0.114;
  const detail = localDetail(colour, alpha, W, H);
  for (let p = 0; p < W * H; p++) {
    if (!use[p]) continue;
    const i = p * 4, kind = MATERIAL_KINDS[pass.material[p]];
    const n = [pass.normal[p * 3], pass.normal[p * 3 + 1], pass.normal[p * 3 + 2]];
    const facing = Math.max(0, n[2]), graze = 1 - facing;
    let gain = ks[p], add = 0, crisp = 0;
    const spec = Math.max(0, n[0] * Hv[0] + n[1] * Hv[1] + n[2] * Hv[2]);
    if (kind === "velvet") gain *= 0.93 + 0.3 * Math.pow(graze, 1.6);
    else if (kind === "leather") add = 38 * Math.pow(spec, 18);
    else if (kind === "metal") add = 90 * Math.pow(spec, 40);
    else if (kind === "wood") { add = 14 * Math.pow(spec, 12); crisp = 0.35; }
    else if (kind === "fabric") crisp = 0.15;
    const before = lumOf(i);
    for (let c = 0; c < 3; c++) out.data[i + c] = colour.data[i + c] * gain + add + crisp * detail[p] * (colour.data[i + c] / Math.max(1, before));
  }
  return out;
}

/** A blur of `v` over the pixels where `use` is set only (others neither give nor take), radius r (box, twice). */
function smoothWithin(v: Float32Array, use: Uint8Array, W: number, H: number, r: number): Float32Array {
  let a = v, w = Float32Array.from(use);
  let num = a.map((x, p) => x * w[p]);
  for (let pass = 0; pass < 2; pass++) {
    num = boxBlur(num, W, H, r); w = boxBlur(w, W, H, r);
  }
  a = new Float32Array(v.length);
  for (let p = 0; p < v.length; p++) a[p] = use[p] && w[p] > 1e-3 ? num[p] / w[p] : v[p];
  return a;
}

/** How much brighter or darker than its neighbourhood (radius 2) each piece pixel is: its fine texture. */
function localDetail(img: Rgba, alpha: Float32Array, W: number, H: number): Float32Array {
  const L = new Float32Array(W * H);
  for (let p = 0; p < W * H; p++) { const i = p * 4; L[p] = img.data[i] * 0.299 + img.data[i + 1] * 0.587 + img.data[i + 2] * 0.114; }
  const use = new Uint8Array(W * H).map((_, p) => (alpha[p] >= 0.5 ? 1 : 0));
  const m = smoothWithin(L, use, W, H, 2);
  return L.map((x, p) => (use[p] ? x - m[p] : 0));
}

function boxBlur(m: Float32Array, W: number, H: number, r: number): Float32Array {
  const t = new Float32Array(m.length), o = new Float32Array(m.length);
  for (let y = 0; y < H; y++) { let s = 0; for (let x = -r; x < W + r; x++) { if (x + r < W && x + r >= 0) s += m[y * W + x + r]; if (x - r - 1 >= 0 && x - r - 1 < W) s -= m[y * W + x - r - 1]; if (x >= 0 && x < W) t[y * W + x] = s / (2 * r + 1); } }
  for (let x = 0; x < W; x++) { let s = 0; for (let y = -r; y < H + r; y++) { if (y + r < H && y + r >= 0) s += t[(y + r) * W + x]; if (y - r - 1 >= 0 && y - r - 1 < H) s -= t[(y - r - 1) * W + x]; if (y >= 0 && y < H) o[y * W + x] = s / (2 * r + 1); } }
  return o;
}

/**
 * Where a placed piece's fabric is by the 3D room (its material image): the recolour's grey-pixel guess narrowed so
 * wood, metal, glass and painted parts never take the fabric's colour (a grey stone top, steel legs). Where the pass
 * doesn't cover the piece (not `mine`), the guess stands.
 */
export function fabricOnly(pass: SurfacePass | undefined, mine: (p: number) => boolean): ((p: number) => boolean) | undefined {
  if (!pass) return undefined;
  return (p) => {
    if (!mine(p) || !pass.material[p]) return true;
    const k = MATERIAL_KINDS[pass.material[p]];
    return k === "fabric" || k === "velvet" || k === "leather";
  };
}

/**
 * A standing piece's reflection in a polished floor, added to its colour image (a "pro-soft" layer adds its colour
 * over the room, so a faint mirrored piece below it reads as the floor's sheen). Per column, the piece mirrored about
 * its lowest pixel, fading out over `reach` of the piece's height; only on pixels `isFloor` says are bare floor (not
 * a rug, not another piece). `strength` 0 (matt) … 0.2 (lacquered).
 */
export function floorReflection(colour: Rgba, alpha: Float32Array, isFloor: (p: number) => boolean, strength: number, reach = 0.14): Rgba {
  const { width: W, height: H } = colour;
  const out: Rgba = { data: new Uint8ClampedArray(colour.data), width: W, height: H };
  if (strength <= 0) return out;
  let y0 = H, y1 = -1;
  for (let p = 0; p < alpha.length; p++) if (alpha[p] >= 0.5) { const y = Math.floor(p / W); if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (y1 < 0) return out;
  const R = Math.max(2, Math.round((y1 - y0 + 1) * reach));
  for (let x = 0; x < W; x++) {
    let low = -1;
    for (let y = y1; y >= y0; y--) if (alpha[y * W + x] >= 0.5) { low = y; break; }
    if (low < 0 || low < y1 - (y1 - y0) * 0.15) continue; // only parts that stand on the floor
    for (let d = 1; d <= R; d++) {
      const y = low + d, src = low - d + 1;
      if (y >= H || src < 0) break;
      const p = y * W + x, q = src * W + x;
      if (alpha[p] >= 0.5 || !isFloor(p) || alpha[q] < 0.5) continue;
      const w = strength * (1 - d / (R + 1)) ** 2;
      for (let c = 0; c < 3; c++) out.data[p * 4 + c] = Math.min(255, out.data[p * 4 + c] + colour.data[q * 4 + c] * w);
    }
  }
  return out;
}
