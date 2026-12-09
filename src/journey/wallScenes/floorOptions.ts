/**
 * Floor options without the image AI. The 3D room draws the new floor (its pattern in its colour, unlit, through
 * the wall's own camera: showroom3d/scene.ts renderFloorOption) and this lays the empty room's own light over it:
 * the photo's floor, blurred far beyond its planks' grain, gives where it is brighter or darker (daylight from a
 * window, the corners' falloff), and how bright the photo shows the room's own floor colour gives the exposure. So
 * the new floor sits in the photo's light, and nothing else of the picture is touched.
 *
 * Pure functions on raw RGBA pixels, so they run in the browser and in tests alike.
 */
import type { Rgba } from "./layers";

const lum = (r: number, g: number, b: number) => r * 0.299 + g * 0.587 + b * 0.114;
const hexRgb = (h: string) => { const n = parseInt(h.replace("#", "").slice(0, 6), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

/** One box-blur pass, radius r (sums, not means). */
function boxSum(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const t = new Float32Array(src.length), o = new Float32Array(src.length);
  for (let y = 0; y < h; y++) { let s = 0; for (let x = -r; x < w + r; x++) { if (x + r < w && x + r >= 0) s += src[y * w + x + r]; if (x - r - 1 >= 0 && x - r - 1 < w) s -= src[y * w + x - r - 1]; if (x >= 0 && x < w) t[y * w + x] = s; } }
  for (let x = 0; x < w; x++) { let s = 0; for (let y = -r; y < h + r; y++) { if (y + r < h && y + r >= 0) s += t[(y + r) * w + x]; if (y - r - 1 >= 0 && y - r - 1 < h) s -= t[(y - r - 1) * w + x]; if (y >= 0 && y < h) o[y * w + x] = s; } }
  return o;
}
/** `v` blurred over the pixels where `on` is set only (normalised: the rest of the picture doesn't count), twice. */
function blurWithin(v: Float32Array, on: Uint8Array, w: number, h: number, r: number): Float32Array {
  let a = v;
  const m = Float32Array.from(on);
  for (let pass = 0; pass < 2; pass++) {
    const num = boxSum(a.map((x, p) => (on[p] ? x : 0)), w, h, r), den = boxSum(m, w, h, r);
    a = num.map((x, p) => (den[p] > 0 ? x / den[p] : 0));
  }
  return a;
}

/**
 * The empty room with its floor replaced by `pattern` (the 3D room's render of the new floor, alpha 255 where it
 * is). `floor`: where the photo shows the floor (0–1, segmentation of the empty room). `ownHex`: the floor colour the
 * room was made with, so the photo's exposure of it is known. Floor pixels the render doesn't cover (the AI's floor
 * runs a few pixels past the 3D floor's edge) take the nearest rendered floor pixel in their column.
 */
export function floorFromPattern(plate: Rgba, floor: Float32Array, pattern: Rgba, ownHex: string, newHex: string): Rgba {
  const { width: w, height: h } = plate;
  const on = new Uint8Array(w * h);
  for (let p = 0; p < on.length; p++) if (floor[p] >= 0.5) on[p] = 1;
  // the photo's light on its floor: luminance, blurred far past the planks (5% of the picture's width)
  const L = new Float32Array(w * h);
  let n = 0;
  for (let p = 0; p < L.length; p++) if (on[p]) { const i = p * 4; L[p] = lum(plate.data[i], plate.data[i + 1], plate.data[i + 2]); n++; }
  const out: Rgba = { data: new Uint8ClampedArray(plate.data), width: w, height: h };
  if (!n) return out;
  const light = blurWithin(L, on, w, h, Math.max(2, Math.round(w * 0.05)));
  // exposure: how bright the photo shows the room's own floor colour (on average)
  const own = hexRgb(ownHex), ownL = Math.max(8, lum(own[0], own[1], own[2]));
  const nw = hexRgb(newHex), newL = Math.max(8, lum(nw[0], nw[1], nw[2]));
  // the light, split into how bright the picture shows the floor overall (exposure) and how it varies across it,
  // both held in a natural range: a floor drawn by the 3D room is much brighter than its colour (seen from above in
  // full light), and used as it was a light new floor came out glowing yellow
  const ls: number[] = [];
  for (let p = 0; p < light.length; p += 5) if (on[p]) ls.push(light[p]);
  ls.sort((a, b) => a - b);
  const mid = Math.max(1, ls[ls.length >> 1] ?? ownL);
  const exposure = Math.min(1.2, Math.max(0.6, mid / ownL));
  // the render's own mean brightness against its colour's (its texture is grey, its material a little bright), so
  // only the texture's variation is kept and the colour is the option's
  let rs = 0, rn = 0;
  for (let p = 0; p < on.length; p++) if (pattern.data[p * 4 + 3] >= 128) { const i = p * 4; rs += lum(pattern.data[i], pattern.data[i + 1], pattern.data[i + 2]); rn++; }
  if (!rn) return out;
  const texLevel = rs / rn;
  for (let x = 0; x < w; x++) {
    // nearest rendered floor pixel in this column, looking down first (the floor's far edge is the wall's base)
    for (let y = 0; y < h; y++) {
      const p = y * w + x;
      if (!on[p]) continue;
      let q = p;
      if (pattern.data[q * 4 + 3] < 128) {
        q = -1;
        for (let d = 1; d < h && q < 0; d++) {
          if (y + d < h && pattern.data[((y + d) * w + x) * 4 + 3] >= 128) q = (y + d) * w + x;
          else if (y - d >= 0 && pattern.data[((y - d) * w + x) * 4 + 3] >= 128) q = (y - d) * w + x;
        }
        if (q < 0) continue;
      }
      // the new floor (the render, brought to its colour's own brightness) at the photo's light there: the light
      // here over how bright the room's own floor colour is, so a floor of the same colour comes out as bright
      const k = exposure * Math.min(1.15, Math.max(0.6, light[p] / mid)) * (newL / texLevel);
      const i = p * 4, j = q * 4;
      for (let c = 0; c < 3; c++) out.data[i + c] = Math.round(pattern.data[j + c] * k);
    }
  }
  return out;
}

/** The floor options the 3D room can draw, by the names wallScenes/items.ts gives them. */
export function floorOptionFor(name: string, roomFloor: string): { pattern: "planks" | "herringbone"; hex: string } | null {
  if (/herringbone/i.test(name)) return { pattern: "herringbone", hex: roomFloor };
  if (/light oak/i.test(name)) return { pattern: "planks", hex: LIGHT_OAK };
  return null;
}
const LIGHT_OAK = "#CDB089";
