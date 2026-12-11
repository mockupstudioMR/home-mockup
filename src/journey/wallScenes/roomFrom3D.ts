/**
 * The empty room of a library wall without the image AI: the 3D room's own view, with the surface library's
 * ready-made layers laid in it (library/surfaceLibrary.ts) at the room's scale and in the 3D room's light:
 *   - the wall: its finish texture tiled across the wall at the wall's scale (one picture = its tileCm), in the
 *     wall's colour (white by default: colours are repainted on it as before);
 *   - the floor: its texture laid through the wall's 3D camera (scene.ts renderFloorOption), in the room's floor
 *     colour for its main option;
 *   - doors and windows: their library pictures scaled into their boxes of the 3D view, like furniture pieces.
 * The light (falloff along the wall, the darker floor by the wall, corners) is the 3D room's own (scene.ts
 * renderLightPass), relative to the middle of each surface. Pure functions here, so they run in tests too.
 */
import type { Rgba } from "./layers";
import { dyeSurface, hexRgb } from "./wallPaint";

const lum = (d: ArrayLike<number>, i: number) => d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;

/**
 * A floor or wall texture is a photograph that fills its square. One with see-through parts isn't a texture: it was
 * made as a furniture piece (on transparency), which tiled across a wall shows as rows of black-edged shapes. Such a
 * picture is never laid (the 3D room's own drawing shows instead) and the admin is told to remake it.
 */
export function isTextureUsable(tex: Rgba): boolean {
  let clear = 0;
  const n = tex.width * tex.height;
  for (let p = 0; p < n; p += 4) if (tex.data[p * 4 + 3] < 250) clear++;
  return clear < (n / 4) * 0.01;
}

/** The light on a surface (`mask`), 1 at its middle brightness: from the 3D room's all-white light pass. */
export function lightOn(pass: Rgba, mask: Float32Array): Float32Array {
  const ls: number[] = [];
  for (let p = 0; p < mask.length; p += 3) if (mask[p] >= 0.5) ls.push(lum(pass.data, p * 4));
  ls.sort((a, b) => a - b);
  const mid = Math.max(1, ls.length ? ls[ls.length >> 1] : 255);
  const out = new Float32Array(mask.length).fill(1);
  // within 0.6–1.15 of its middle: the light only shades a surface (falloff, a corner), it never burns one out
  for (let p = 0; p < mask.length; p++) if (mask[p] >= 0.5) out[p] = Math.min(1.15, Math.max(0.6, lum(pass.data, p * 4) / mid));
  return out;
}

/**
 * A texture made seamless, without ghosting. Tiled as it was made, a texture whose edges don't match shows a line every
 * tile (a plaster wall showed a step of some 4 levels across its whole width). Each axis is checked on its own: an
 * axis whose edges already meet (the step across them no bigger than SEAM_OK × the texture's own bigger steps
 * between neighbouring rows or columns, its joints included: a seamless library texture) is left exactly as it is. On an axis that doesn't, only a narrow band at the
 * tile's edges (BAND of the tile each side) is blended with the texture shifted by half a tile, which runs on across
 * the seam. (10 Dec 2026 this blended from 30% out, the whole tile but its middle: planks, herringbone and tiles came
 * out doubled, their grain and joints crossing in a zigzag.) Same size, opaque.
 */
export function seamless(tex: Rgba): Rgba {
  const { width: w, height: h, data: d } = tex;
  const out: Rgba = { data: new Uint8ClampedArray(d), width: w, height: h };
  for (let i = 3; i < out.data.length; i += 4) out.data[i] = 255;
  if (w < 8 || h < 8) return out;
  const diff = (p: number, q: number) => Math.abs(d[p * 4] - d[q * 4]) + Math.abs(d[p * 4 + 1] - d[q * 4 + 1]) + Math.abs(d[p * 4 + 2] - d[q * 4 + 2]);
  // the step across each seam against the steps between neighbouring rows (columns) inside the texture: a seam that
  // falls on a plank's joint is as big as the texture's other joints, so it is fine (its 95th percentile step)
  const steps = (n: number, len: number, at: (k: number, t: number) => number) => {
    const s: number[] = [];
    for (let k = 0; k < n - 1; k++) { let t = 0; for (let u = 0; u < len; u++) t += diff(at(k, u), at(k + 1, u)); s.push(t / len); }
    let seam = 0; for (let u = 0; u < len; u++) seam += diff(at(n - 1, u), at(0, u));
    s.sort((p, q) => p - q);
    return { seam: seam / len, usual: s[Math.floor(s.length * 0.95)] ?? 0 };
  };
  const cols = steps(w, h, (k, u) => u * w + k), rows = steps(h, w, (k, u) => k * w + u);
  const fixX = cols.seam > SEAM_OK * Math.max(1, cols.usual), fixY = rows.seam > SEAM_OK * Math.max(1, rows.usual);
  if (!fixX && !fixY) return out;
  // 0 inside the tile, rising to 1 at its edge over BAND of the tile
  const edge = (t: number) => { const e = Math.min(t, 1 - t); const k = Math.min(1, Math.max(0, 1 - e / BAND)); return k * k * (3 - 2 * k); };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const m = Math.max(fixX ? edge((x + 0.5) / w) : 0, fixY ? edge((y + 0.5) / h) : 0);
    if (m <= 0) continue;
    const i = (y * w + x) * 4, j = (((fixY ? y + (h >> 1) : y) % h) * w + ((fixX ? x + (w >> 1) : x) % w)) * 4;
    for (let c = 0; c < 3; c++) out.data[i + c] = d[i + c] * (1 - m) + d[j + c] * m;
  }
  return out;
}
/** An edge step up to this many times the texture's own steps is seamless already; the band blended otherwise. */
const SEAM_OK = 1.5, BAND = 0.08;

/**
 * A texture tiled across `mask` of a W × H picture: one texture picture covers `tilePx` × `tileHpx` pixels (the wall's
 * scale; less high than wide when the camera looks down at it), starting at (x0, y0).
 */
export function tiled(tex: Rgba, mask: Float32Array, W: number, H: number, tilePx: number, tileHpx = tilePx, x0 = 0, y0 = 0): Rgba {
  const out: Rgba = { data: new Uint8ClampedArray(W * H * 4), width: W, height: H };
  const tw = tex.width, th = tex.height;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x;
    if (mask[p] < 0.5) continue;
    const u = ((((x - x0) / tilePx) % 1) + 1) % 1, v = ((((y - y0) / tileHpx) % 1) + 1) % 1;
    const j = (Math.min(th - 1, Math.floor(v * th)) * tw + Math.min(tw - 1, Math.floor(u * tw))) * 4, i = p * 4;
    out.data[i] = tex.data[j]; out.data[i + 1] = tex.data[j + 1]; out.data[i + 2] = tex.data[j + 2]; out.data[i + 3] = 255;
  }
  return out;
}

/** `img` in the given light (multiplied), where `mask` is. */
export function lit(img: Rgba, light: Float32Array, mask: Float32Array): Rgba {
  const out: Rgba = { data: new Uint8ClampedArray(img.data), width: img.width, height: img.height };
  for (let p = 0; p < light.length; p++) if (mask[p] >= 0.5) for (let c = 0; c < 3; c++) out.data[p * 4 + c] = img.data[p * 4 + c] * light[p];
  return out;
}

/** `layer` laid into `base` where `mask` is (a whole surface: no blending, its edge is the 3D view's). */
export function laid(base: Rgba, layer: Rgba, mask: Float32Array): Rgba {
  const out: Rgba = { data: new Uint8ClampedArray(base.data), width: base.width, height: base.height };
  for (let p = 0; p < mask.length; p++) if (mask[p] >= 0.5) { const i = p * 4; out.data[i] = layer.data[i]; out.data[i + 1] = layer.data[i + 1]; out.data[i + 2] = layer.data[i + 2]; }
  return out;
}

/** The darkest a surface's middle tone is laid (luminance 0–255): a black-stained floor photographed in daylight. */
export const DARKEST_SURFACE = 34;

/**
 * A surface texture in a colour, keeping its grain and pattern (dyeSurface): the main floor in the room's floor
 * colour. A very dark colour is handled like a photograph would show it: its middle tone no darker than
 * DARKEST_SURFACE (same hue), and its grain kept visible by adding the texture's own light and dark (dyeing only
 * multiplies, and at a luminance of 15 the grain of walnut planks is ±3 levels: a flat black floor).
 */
export function inColour(img: Rgba, mask: Float32Array, hex: string): Rgba {
  let [r, g, b] = hexRgb(hex);
  const tl = r * 0.299 + g * 0.587 + b * 0.114;
  if (tl < DARKEST_SURFACE) {
    // lifted towards the same hue's colour at DARKEST_SURFACE (a neutral black becomes a deep charcoal)
    const k = DARKEST_SURFACE / Math.max(1, tl), lift = DARKEST_SURFACE - tl;
    [r, g, b] = [r, g, b].map((v) => Math.min(255, tl > 4 ? v * k : v + lift)) as [number, number, number];
  }
  const out = dyeSurface(img, mask, `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`);
  const l2 = r * 0.299 + g * 0.587 + b * 0.114;
  // the grain added back on dark colours (none from a luminance of 90 up, where dyeing alone keeps it)
  const extra = Math.max(0, (90 - l2) / 90) * 0.35;
  if (extra > 0) {
    const ls: number[] = [];
    for (let p = 0; p < mask.length; p += 2) if (mask[p] >= 0.5) ls.push(lum(img.data, p * 4));
    ls.sort((a, c) => a - c);
    const ref = ls.length ? ls[ls.length >> 1] : 128;
    for (let p = 0; p < mask.length; p++) {
      if (mask[p] < 0.5) continue;
      const i = p * 4, dl = (lum(img.data, i) - ref) * extra;
      for (let c = 0; c < 3; c++) out.data[i + c] = out.data[i + c] + dl;
    }
  }
  return out;
}

/** The floor style the room's floor colour asks for: dark wood walnut, pale wood light oak, else oak. */
export function floorStyleFor(hex: string): string {
  const n = parseInt(hex.replace("#", "").slice(0, 6), 16), l = ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114;
  return l < 95 ? "walnut-planks" : l > 175 ? "light-oak" : "oak-planks";
}
/** The library floor style for a floor option of wallScenes/items.ts, by its name. */
export function floorStyleOf(name: string): string | null {
  return /herringbone/i.test(name) ? "herringbone" : /light oak/i.test(name) ? "light-oak" : /walnut/i.test(name) ? "walnut-planks" : /tile/i.test(name) ? "stone-tiles" : /concrete/i.test(name) ? "concrete" : null;
}

/** How much brighter full sun makes a surface (as scene.ts SUN_GAIN), and its colour: warm afternoon light. */
const SUN_GAIN = 1.5, SUN_TINT = [1.04, 1, 0.9];
/** The sun on a piece: a little less than on the floor (a piece's picture already has its own light and shade). */
export const PIECE_SUN = 0.8;

/** Highlights rolled off from 0.8 up, never past 1 (0–1 → 0–1, the identity below 0.8). */
export const shoulder = (t: number) => (t < 0.8 ? t : 0.8 + 0.2 * (1 - Math.exp(-(t - 0.8) / 0.2)));

/**
 * The room in the sun: where `sun` (0–1, scene.ts renderSunPass) falls on one of `masks` (the wall, the floor), the
 * surface brighter by up to 1 + SUN_GAIN and a little warmer. Doors and windows are left as they are.
 */
export function inSun(img: Rgba, sun: Float32Array, masks: (Float32Array | undefined)[], gain = SUN_GAIN): Rgba {
  const out: Rgba = { data: new Uint8ClampedArray(img.data), width: img.width, height: img.height };
  for (let p = 0; p < sun.length; p++) {
    if (sun[p] < 0.01 || !masks.some((m) => m && m[p] >= 0.5)) continue;
    const i = p * 4, k = gain * sun[p];
    // a soft shoulder (like film) instead of clipping: a sunlit white wall stays just short of white, its texture kept
    for (let c = 0; c < 3; c++) out.data[i + c] = 255 * shoulder((img.data[i + c] * (1 + k * SUN_TINT[c])) / 255);
  }
  return out;
}

/** A wall with sun coming in is exposed for the sun: the room and its pieces this much darker. */
export const SUN_EXPOSURE = 0.86;

/** The whole picture at another exposure (multiplied). */
export function exposed(img: Rgba, k: number): Rgba {
  const out: Rgba = { data: new Uint8ClampedArray(img.data), width: img.width, height: img.height };
  for (let i = 0; i < out.data.length; i += 4) for (let c = 0; c < 3; c++) out.data[i + c] = img.data[i + c] * k;
  return out;
}
