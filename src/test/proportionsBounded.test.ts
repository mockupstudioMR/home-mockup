import { describe, expect, it } from "vitest";
import { MAX_STRETCH, placePiece, proportionateBox } from "@/journey/library/compose";
import type { Rgba } from "@/journey/wallScenes/layers";

/**
 * A piece keeps its photo's proportions (61e485e), but a little stretch towards its place in the 3D room can't be
 * seen, while a piece much smaller than its place leaves it empty (layer benchmark, library 99.45 → 91.7 on 13 Dec).
 * So the photo is stretched up to MAX_STRETCH per axis to fill its place, bottom-centred for the rest.
 */
const W = 100, H = 60;
const solid = (w: number, h: number): Rgba => {
  const r: Rgba = { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
  for (let i = 0; i < r.data.length; i += 4) r.data.set([120, 90, 60, 255], i);
  return r;
};
const count = (a: Float32Array) => a.reduce((n, v) => n + (v >= 0.5 ? 1 : 0), 0);

describe("a piece's photo kept in proportion, stretched a little to fill its 3D place", () => {
  it("fills its place exactly when the proportions differ by up to MAX_STRETCH", () => {
    const place = { x0: 10, y0: 10, x1: 70, y1: 50 }; // 60 × 40
    expect(proportionateBox({ x0: 0, y0: 0, x1: 50, y1: 40 }, place)).toEqual(place); // 1.2× wider: filled
    expect(count(placePiece(solid(50, 40), place, W, H).alpha)).toBe(60 * 40);
  });
  it("keeps the photo's proportions for the rest of a larger mismatch, bottom-centred", () => {
    const place = { x0: 10, y0: 10, x1: 90, y1: 50 }; // 80 × 40, the photo is square
    const b = proportionateBox({ x0: 0, y0: 0, x1: 40, y1: 40 }, place);
    expect(b.y1).toBe(50);
    expect(b.y0).toBe(10);
    expect(b.x1 - b.x0).toBe(Math.round(40 * (1 + MAX_STRETCH)));
    expect((b.x0 + b.x1) / 2).toBeCloseTo(50, 0);
  });
  it("an exact fit (openings) still fills its place whatever the proportions", () => {
    const place = { x0: 10, y0: 10, x1: 90, y1: 50 };
    expect(count(placePiece(solid(40, 40), place, W, H, false, undefined, false).alpha)).toBe(80 * 40);
  });
});
