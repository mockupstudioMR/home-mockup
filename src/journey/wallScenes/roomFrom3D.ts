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
 * A texture made seamless: tiled as it was made, its edges meet as a visible line every tile (a plaster wall showed a
 * step of some 4 levels across its whole width). Each pixel is blended with the texture shifted by half a tile, more
 * so towards the tile's edges (smoothstep from 30% out): the edges then all show the shifted copy's middle, which
 * runs on across the seam, and the middle stays the texture itself. Same size, opaque.
 */
export function seamless(tex: Rgba): Rgba {
  const { width: w, height: h, data: d } = tex;
  const out: Rgba = { data: new Uint8ClampedArray(d.length), width: w, height: h };
  const edge = (t: number) => { const e = Math.abs(t - 0.5) * 2; const k = Math.min(1, Math.max(0, (e - 0.3) / 0.7)); return k * k * (3 - 2 * k); };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const m = Math.max(edge((x + 0.5) / w), edge((y + 0.5) / h));
    const i = (y * w + x) * 4, j = (((y + (h >> 1)) % h) * w + ((x + (w >> 1)) % w)) * 4;
    for (let c = 0; c < 3; c++) out.data[i + c] = d[i + c] * (1 - m) + d[j + c] * m;
    out.data[i + 3] = 255;
  }
  return out;
}

/**
 * A texture tiled across `mask` of a W × H picture: one texture picture covers `tilePx` × `tileHpx` pixels (the wall's
 * scale; less high than wide when the camera looks down at it), starting at (x0, y0).
 */
export function tiled(tex: Rgba, mask: Float32Array, W: number, H: number, tilePx: number, tileHpx = tilePx, x0 = 0, y0 = 0): Rgba {
  const out: Rgba = { data: new Uint8ClampedArray(W * H * 4), width: W, height: H };
  // shrunk to the tile's size first (each texel the mean of the ones it covers), then read smoothly: read one texel per
  // pixel from a 1024 px parquet laid as a 200 px tile, its boards shimmered into moiré
  const src = shrinkTo(tex, Math.max(2, Math.round(tilePx)), Math.max(2, Math.round(tileHpx)));
  const tw = src.width, th = src.height, d = src.data;
  const at = (x: number, y: number, c: number) => d[((((y % th) + th) % th) * tw + (((x % tw) + tw) % tw)) * 4 + c];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x;
    if (mask[p] < 0.5) continue;
    const u = ((((x + 0.5 - x0) / tilePx) % 1) + 1) % 1 * tw - 0.5, v = ((((y + 0.5 - y0) / tileHpx) % 1) + 1) % 1 * th - 0.5;
    const ux = Math.floor(u), vy = Math.floor(v), fx = u - ux, fy = v - vy, i = p * 4;
    for (let c = 0; c < 3; c++) out.data[i + c] = (at(ux, vy, c) * (1 - fx) + at(ux + 1, vy, c) * fx) * (1 - fy) + (at(ux, vy + 1, c) * (1 - fx) + at(ux + 1, vy + 1, c) * fx) * fy;
    out.data[i + 3] = 255;
  }
  return out;
}

/** `img` shrunk to at most w × h by averaging (never enlarged): a texture's own detail at the size it is shown. */
export function shrinkTo(img: Rgba, w: number, h: number): Rgba {
  if (img.width <= w * 1.2 && img.height <= h * 1.2) return img;
  const W = Math.min(img.width, w), H = Math.min(img.height, h), out: Rgba = { data: new Uint8ClampedArray(W * H * 4), width: W, height: H };
  const sx = img.width / W, sy = img.height / H;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const xa = Math.floor(x * sx), xb = Math.max(xa + 1, Math.floor((x + 1) * sx)), ya = Math.floor(y * sy), yb = Math.max(ya + 1, Math.floor((y + 1) * sy));
    let r = 0, g = 0, b = 0, n = 0;
    for (let yy = ya; yy < yb; yy++) for (let xx = xa; xx < xb; xx++) { const j = (yy * img.width + xx) * 4; r += img.data[j]; g += img.data[j + 1]; b += img.data[j + 2]; n++; }
    out.data.set([r / n, g / n, b / n, 255], (y * W + x) * 4);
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
