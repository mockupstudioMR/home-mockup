import { describe, expect, it } from "vitest";
import { combineShade, matteToSketch, smoothWarp, SHADOW_FLOOR } from "@/journey/library/compose";
import { onlyWall } from "@/journey/wallScenes/runner";
import { resolveLight, softSun } from "@/journey/showroom3d/roomLight";
import type { Rgba } from "@/journey/wallScenes/layers";

/** Phase A of the hyperreal plan (14 Dec 2026): what broke the illusion on Monica's live walls. */
describe("phase A", () => {
  it("the wall paint stays on the wall: never on the door or its glass", () => {
    const fill = new Float32Array([1, 1, 1, 1, 1]), wall = new Uint8Array([1, 1, 0, 0, 0]);
    expect(Array.from(onlyWall(fill, wall, 5))).toEqual([1, 1, 1, 0, 0]); // 1 px slack at the wall's edge
  });
  it("the AI's studio floor round a piece is cut away against its sketch; the piece stays", () => {
    const W = 40, H = 40, piece: Rgba = { data: new Uint8ClampedArray(W * H * 4), width: W, height: H };
    const sketch = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const inSketch = x >= 12 && x < 28 && y >= 8 && y < 30;
      if (inSketch) sketch[y * W + x] = 1;
      // the piece (dark wood) where the sketch is, an opaque grey floor all round it (not reaching the border)
      if (x >= 3 && x < 37 && y >= 3 && y < 37) piece.data.set(inSketch ? [90, 60, 40, 255] : [190, 190, 186, 255], (y * W + x) * 4);
    }
    const out = matteToSketch(piece, { mask: sketch, width: W, height: H }).data;
    expect(out[(20 * W + 20) * 4 + 3]).toBe(255); // the piece
    expect(out[(5 * W + 5) * 4 + 3]).toBe(0); // far out: gone
    expect(out[(20 * W + 29) * 4 + 3]).toBe(0); // next to it, the floor's colour: gone
  });
  it("shadows don't multiply into black", () => {
    expect(combineShade(255, 120)).toBe(120);
    expect(combineShade(60, 60)).toBeGreaterThan(Math.round((60 * 60) / 255));
    expect(combineShade(10, 10)).toBe(Math.round(255 * SHADOW_FLOOR));
    expect(combineShade(0, 200)).toBe(0); // the piece itself stays black
  });
  it("the shape fit's warp rises steadily: no repeated rows, no jumps", () => {
    const n = 40, stairs = Array.from({ length: n }, (_, i) => (Math.floor(i / 8) * 8 + 0.5) / n);
    const s = smoothWarp(stairs, n);
    for (let i = 1; i < n; i++) { expect(s[i] - s[i - 1]).toBeGreaterThanOrEqual(0.4 / n - 1e-9); expect(s[i] - s[i - 1]).toBeLessThanOrEqual(2.5 / n + 1e-9); }
  });
  it("soft window light is a gentle glow; sunny keeps the bright patch", () => {
    const W = 20, H = 1, patch = new Float32Array(W).map((_, x) => (x >= 8 && x < 12 ? 1 : 0));
    const box = (m: Float32Array) => m; // no blur: only the strength
    expect(Math.max(...softSun(patch, W, H, resolveLight(undefined, null), false, box))).toBeCloseTo(0.4);
    expect(Math.max(...softSun(patch, W, H, resolveLight({ preset: "sunny" }, null), false, box))).toBeCloseTo(1);
    expect(Math.max(...softSun(patch, W, H, resolveLight({ preset: "sunny" }, null), true, box))).toBeCloseTo(0.6); // on pieces weaker
  });
});

describe("phase A, after Monica's live check (14 Dec)", () => {
  it("a door's colour dyes its paint, never its glass or the garden through it", async () => {
    const { doorPaintMask } = await import("@/journey/wallScenes/openingOptions");
    const img: Rgba = { data: new Uint8ClampedArray([200, 195, 185, 255, 205, 200, 190, 255, 120, 150, 110, 255, 220, 230, 238, 255]), width: 4, height: 1 };
    expect(Array.from(doorPaintMask(img, [1, 1, 1, 1]))).toEqual([1, 1, 0, 0]);
    // a pale spot of the garden (paint-coloured) inside the glass, not joined to the door's edge: never dyed
    const W = 7, H = 3, door = new Array(W * H).fill(1), pix: Rgba = { data: new Uint8ClampedArray(W * H * 4), width: W, height: H };
    for (let p = 0; p < W * H; p++) pix.data.set([200, 195, 185, 255], p * 4);
    for (const p of [9, 10, 11]) pix.data.set([60, 100, 50, 255], p * 4); // the garden round it
    pix.data.set([200, 195, 185, 255], 10 * 4); // …and in it, a pale spot like the paint
    for (const p of [2, 3, 4, 16, 17, 18]) pix.data.set([60, 100, 50, 255], p * 4);
    const mk = doorPaintMask(pix, door);
    expect(mk[0]).toBe(1);
    expect(mk[10]).toBe(0);
  });
  it("a picture that doesn't line up with today's sketch is left as it is", () => {
    const W = 30, H = 30, piece: Rgba = { data: new Uint8ClampedArray(W * H * 4), width: W, height: H };
    const sketch = new Uint8Array(W * H);
    for (let y = 10; y < 20; y++) for (let x = 10; x < 20; x++) sketch[y * W + x] = 1;
    // the real piece is much wider than the sketch, in one colour
    for (let y = 8; y < 22; y++) for (let x = 1; x < 29; x++) piece.data.set([60, 90, 70, 255], (y * W + x) * 4);
    expect(Array.from(matteToSketch(piece, { mask: sketch, width: W, height: H }).data)).toEqual(Array.from(piece.data));
  });
});
