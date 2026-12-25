import { describe, expect, it } from "vitest";
import { fitRowsToShape, placePiece } from "@/journey/library/compose";
import type { Rgba } from "@/journey/wallScenes/layers";

/**
 * A placed library piece's rows and columns moved onto the 3D outline's own ends: the shape fit lines the columns up
 * for the piece as a whole only, so a round table's foot narrower in the sample than in the plan stayed narrow, its
 * sides missing (layer benchmark, library 99.32 → 99.5; round-dining D 98.7 → 99.6). A row far from the outline's
 * (a leg the sample lacks) is left as it is.
 */
const W = 60, H = 40;
const blank = (w: number, h: number): Rgba => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
const rect = (img: Rgba, x0: number, y0: number, x1: number, y1: number) => {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) img.data.set([200, 120, 60, 255], (y * img.width + x) * 4);
};
const mask = (fill: (x: number, y: number) => boolean) => Uint8Array.from({ length: W * H }, (_, p) => (fill(p % W, Math.floor(p / W)) ? 1 : 0));
const rowSpan = (a: Float32Array, y: number) => {
  let l = -1, r = -1;
  for (let x = 0; x < W; x++) if (a[y * W + x] >= 0.5) { if (l < 0) l = x; r = x; }
  return [l, r];
};

describe("rows and columns lined up with the 3D outline", () => {
  const target = { x0: 10, y0: 10, x1: 50, y1: 30 };
  it("a foot narrower in the sample than in the plan is widened onto the plan's foot", () => {
    // the sample: a top (full width) and a 16-wide foot; the plan: the same top and a 20-wide foot
    const piece = blank(40, 20);
    rect(piece, 0, 0, 40, 8);
    rect(piece, 12, 8, 28, 20);
    const shape = mask((x, y) => y >= 10 && y < 30 && (y < 18 ? x >= 10 && x < 50 : x >= 20 && x < 40));
    const placed = placePiece(piece, target, W, H, false, shape, false);
    expect(rowSpan(placed.alpha, 25)).toEqual([20, 39]);
  });
  it("a row much wider in the outline (a part the sample lacks) is left alone", () => {
    const colour = blank(W, H), alpha = new Float32Array(W * H);
    for (let x = 28; x < 32; x++) alpha[20 * W + x] = 1; // a 4-wide post
    const shape = mask((x, y) => y === 20 && x >= 10 && x < 50); // the outline: a 40-wide shelf there
    const out = fitRowsToShape({ colour, alpha }, shape, target, W, H);
    expect(rowSpan(out.alpha, 20)).toEqual([28, 31]);
  });
  it("a row that matches already is unchanged", () => {
    const colour = blank(W, H), alpha = new Float32Array(W * H);
    for (let x = 10; x < 50; x++) alpha[15 * W + x] = 1;
    const shape = mask((x, y) => y === 15 && x >= 10 && x < 50);
    expect(rowSpan(fitRowsToShape({ colour, alpha }, shape, target, W, H).alpha, 15)).toEqual([10, 49]);
  });
});
