import { describe, expect, it } from "vitest";
import { photoFinish, toneCurve } from "@/journey/library/compose";
import { DARKEST_SURFACE, inColour, seamless, tiled } from "@/journey/wallScenes/roomFrom3D";
import type { Rgba } from "@/journey/wallScenes/layers";

const pic = (w: number, h: number, f: (x: number, y: number) => number[]): Rgba => {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set([...f(x, y), 255], (y * w + x) * 4);
  return { data: d, width: w, height: h };
};
const lum = (img: Rgba, x: number, y: number) => { const i = (y * img.width + x) * 4; return img.data[i] * 0.299 + img.data[i + 1] * 0.587 + img.data[i + 2] * 0.114; };

describe("photo finish keeps the darks", () => {
  it("the tone curve keeps 0 and 1, is monotone, and never takes more than an eighth off a dark tone", () => {
    expect(toneCurve(0)).toBe(0);
    expect(toneCurve(1)).toBeCloseTo(1, 6);
    for (let v = 1; v < 256; v++) expect(toneCurve(v / 255)).toBeGreaterThanOrEqual(toneCurve((v - 1) / 255));
    for (const v of [8, 15, 30, 50]) expect(toneCurve(v / 255) * 255).toBeGreaterThan(v * 0.87);
    // still a little contrast in the mid-tones
    expect(toneCurve(0.6) - toneCurve(0.4)).toBeGreaterThan(0.2);
  });
  it("a dark floor keeps its value through the finish (it was halved: walnut came out black)", () => {
    const W = 40, H = 20;
    const floor = pic(W, H, () => [40, 28, 20]);
    const out = photoFinish(floor);
    const i = (10 * W + 20) * 4; // the middle: no vignette
    expect(out.data[i]).toBeGreaterThanOrEqual(34);
    expect(out.data[i + 2]).toBeGreaterThanOrEqual(14);
  });
});

describe("textures tile without seams", () => {
  // a texture whose left and right (top and bottom) edges don't match: a plaster picture that isn't seamless
  const S = 32;
  const tex = pic(S, S, (x, y) => { const v = 200 + x * 1.2 + y * 0.8; return [v, v, v]; });
  it("seamless: the step where one tile meets the next is gone, the middle stays the texture", () => {
    const m = new Float32Array(96 * 64).fill(1);
    const step = (img: Rgba) => Math.abs(lum(img, 32, 10) - lum(img, 31, 10)) + Math.abs(lum(img, 10, 32) - lum(img, 10, 31));
    const before = tiled(tex, m, 96, 64, S), after = tiled(seamless(tex), m, 96, 64, S);
    expect(step(before)).toBeGreaterThan(40);
    expect(step(after)).toBeLessThan(5);
    const s = seamless(tex);
    expect(lum(s, 16, 16)).toBeCloseTo(lum(tex, 16, 16), 0);
    expect(s.data[3]).toBe(255);
  });
});

describe("seamless never doubles a pattern", () => {
  // planks that already tile: grain along x (a whole number of waves per tile), a joint every 8 rows
  const S = 48;
  const planks = pic(S, S, (x, y) => { const v = y % 8 === 0 ? 90 : 160 + 30 * Math.sin((2 * Math.PI * x * 3) / S + (y >> 3)); return [v, v * 0.8, v * 0.6]; });
  it("a texture that already tiles is left exactly as it is (no ghost of a shifted copy)", () => {
    const out = seamless(planks);
    expect(Array.from(out.data)).toEqual(Array.from(planks.data));
  });
  it("one that doesn't is blended only in a narrow band at its edges: its middle and most of the tile stay itself", () => {
    const rough = pic(S, S, (x, y) => { const v = (y % 8 === 0 ? 90 : 160) + x * 1.5; return [v, v * 0.8, v * 0.6]; }); // a step across x
    const out = seamless(rough);
    for (const x of [6, 12, 24, 36, 41]) expect(out.data[(20 * S + x) * 4]).toBe(rough.data[(20 * S + x) * 4]);
    expect(Math.abs(out.data[(20 * S + S - 1) * 4] - out.data[20 * S * 4])).toBeLessThan(Math.abs(rough.data[(20 * S + S - 1) * 4] - rough.data[20 * S * 4]) / 3);
    // the joints (rows) are not blended: only the axis with a seam is
    expect(out.data[(8 * S + 24) * 4]).toBe(rough.data[(8 * S + 24) * 4]);
  });
});

describe("dark surfaces keep their grain", () => {
  const W = 60, H = 20;
  // planks: a light wood texture with grain lines
  const planks = pic(W, H, (x, y) => { const v = 150 + (x % 6 < 2 ? -30 : 10) + (y % 5) * 3; return [v, v * 0.8, v * 0.6]; });
  const all = new Float32Array(W * H).fill(1);
  it("a near-black floor colour is laid as deep charcoal with visible grain, not flat black", () => {
    const out = inColour(planks, all, "#0F0F0F");
    const ls: number[] = [];
    for (let x = 0; x < W; x++) ls.push(lum(out, x, 10));
    ls.sort((a, b) => a - b);
    expect(ls[ls.length >> 1]).toBeGreaterThanOrEqual(DARKEST_SURFACE - 6);
    expect(ls[ls.length - 1] - ls[0]).toBeGreaterThan(12); // grain shows
  });
  it("a light colour is dyed exactly as before (no lift, no extra grain)", () => {
    const out = inColour(planks, all, "#C8A27A");
    const ref = planks; // dyeSurface: colour × the texture's light against its middle
    const mid = (() => { const ls: number[] = []; for (let p = 0; p < W * H; p += 2) ls.push(ref.data[p * 4] * 0.299 + ref.data[p * 4 + 1] * 0.587 + ref.data[p * 4 + 2] * 0.114); ls.sort((a, b) => a - b); return ls[ls.length >> 1]; })();
    const k = lum(ref, 3, 10) / mid;
    expect(out.data[(10 * W + 3) * 4]).toBeCloseTo(Math.min(255, 0xc8 * k), -0.5);
  });
});
