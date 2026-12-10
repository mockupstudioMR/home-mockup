/**
 * Before / after pictures for the rendering realism changes (Phase 1). Synthetic and deterministic: a plaster
 * texture that isn't seamless tiled on a wall, a plank texture dyed in a near-black floor colour, a dark plum sofa
 * with deep cushion gaps, all through the photo finish. "Before" uses the code as it was before 10 Dec 2026 (copied
 * here), "after" the app's code. Run: npx vite-node quality/realism/demo.ts → quality/realism/*.png
 */
import { writeFileSync } from "node:fs";
import { photoFinish } from "@/journey/library/compose";
import { dyeSurface } from "@/journey/wallScenes/wallPaint";
import { inColour, seamless, tiled } from "@/journey/wallScenes/roomFrom3D";
import type { Rgba } from "@/journey/wallScenes/layers";
import { encodePng } from "../png";

const W = 480, H = 300, FLOOR = 200;
const rnd = (x: number, y: number) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
const pic = (w: number, h: number, f: (x: number, y: number) => number[]): Rgba => {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set([...f(x, y), 255], (y * w + x) * 4);
  return { data: d, width: w, height: h };
};
// plaster: soft blotches plus a light gradient across the tile, so its edges don't meet (as many AI textures)
const plaster = pic(120, 120, (x, y) => { const b = 236 + 6 * Math.sin(x / 9) * Math.cos(y / 13) + (rnd(x >> 2, y >> 2) - 0.5) * 6 + (x + y) * 0.04 - 5; return [b, b - 2, b - 5]; });
// planks: grain along x, a seam every 24 rows
const planks = pic(240, 120, (x, y) => { const g = 150 + 25 * Math.sin(x / 7 + Math.sin(y / 3) * 2) + (rnd(x, y) - 0.5) * 20 - (y % 24 < 1 ? 60 : 0); return [g, g * 0.78, g * 0.58]; });

const oldCurve = (x: number) => Math.min(1, Math.max(0, x + 0.08 * Math.sin(2 * Math.PI * x) * -0.5 * (1 - x) * 2));
function oldFinish(img: Rgba): Rgba {
  // photoFinish as it was: the same vignette, white balance and grain, the old curve
  const out = photoFinish(img), curve = new Uint8ClampedArray(256), now = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) curve[v] = Math.round(255 * oldCurve(v / 255));
  // the finish is curve(other steps(v)): undo today's curve on its output and apply the old one
  for (let v = 0; v < 256; v++) now[v] = Math.round(255 * (v / 255 - (0.12 * Math.sin((2 * Math.PI * v) / 255)) / (2 * Math.PI)));
  const inv = new Uint8ClampedArray(256);
  for (let v = 0, k = 0; v < 256; v++) { while (k < 255 && now[k] < v) k++; inv[v] = k; }
  for (let i = 0; i < out.data.length; i += 4) for (let c = 0; c < 3; c++) out.data[i + c] = curve[inv[out.data[i + c]]];
  return out;
}

function scene(after: boolean): Rgba {
  const wallM = new Float32Array(W * H), floorM = new Float32Array(W * H);
  for (let p = 0; p < W * H; p++) (Math.floor(p / W) < FLOOR ? wallM : floorM)[p] = 1;
  const wall = tiled(after ? seamless(plaster) : plaster, wallM, W, H, 120);
  const fl = tiled(after ? seamless(planks) : planks, floorM, W, H, 240, 120);
  const floor = after ? inColour(fl, floorM, "#121212") : dyeSurface(fl, floorM, "#121212");
  const img = pic(W, H, () => [0, 0, 0]);
  for (let p = 0; p < W * H; p++) { const src = wallM[p] ? wall : floor; for (let c = 0; c < 3; c++) img.data[p * 4 + c] = src.data[p * 4 + c]; }
  // a plum sofa with two deep cushion gaps and its dark base
  for (let y = 140; y < 215; y++) for (let x = 140; x < 340; x++) {
    const gap = Math.abs(x - 207) < 2 || Math.abs(x - 273) < 2, shade = 1 - (y - 140) / 300;
    const v = gap ? [26, 10, 30] : y > 205 ? [30, 22, 18] : [92 * shade, 30 * shade, 98 * shade];
    img.data.set(v, (y * W + x) * 4);
  }
  return after ? photoFinish(img) : oldFinish(img);
}

const b = scene(false), a = scene(true), gap = 8;
const both = pic(W * 2 + gap, H, () => [255, 255, 255]);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  both.data.set(b.data.subarray((y * W + x) * 4, (y * W + x) * 4 + 4), (y * both.width + x) * 4);
  both.data.set(a.data.subarray((y * W + x) * 4, (y * W + x) * 4 + 4), (y * both.width + x + W + gap) * 4);
}
writeFileSync("quality/realism/before-after.png", encodePng(both));
const mean = (img: Rgba, y0: number, y1: number) => { let s = 0, n = 0; for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; s += img.data[i] * 0.299 + img.data[i + 1] * 0.587 + img.data[i + 2] * 0.114; n++; } return s / n; };
const sd = (img: Rgba, y0: number, y1: number) => { const m = mean(img, y0, y1); let s = 0, n = 0; for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; s += (img.data[i] * 0.299 + img.data[i + 1] * 0.587 + img.data[i + 2] * 0.114 - m) ** 2; n++; } return Math.sqrt(s / n); };
console.log(JSON.stringify({ floorMean: [mean(b, 230, 290), mean(a, 230, 290)], floorGrain: [sd(b, 230, 290), sd(a, 230, 290)] }));
