import { describe, expect, it } from "vitest";
import { cleanPiece, coreBox, placePiece } from "@/journey/library/compose";
import type { Rgba } from "@/journey/wallScenes/layers";

/**
 * The AI often leaves a soft shadow pool under a piece; cleanPiece keeps soft pixels within 2 px of the piece (it can't
 * tell them from anti-aliasing), so the pool's first rows under the feet counted as the piece's bottom rows: placed,
 * the piece came out squashed up off its floor line, its plinth's ends missing and its bottom row the pool's dark
 * colour (layer benchmark, realistic sideboards, 16 Dec 2026). Only the piece's solid pixels set its box now.
 */
const w = 60, h = 40;
const piece = () => {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 10; y < 30; y++) for (let x = 10; x < 50; x++) d.set([60, 120, 80, 255], (y * w + x) * 4); // the sideboard
  // a soft pool under it, two rows deep, wider in the middle
  for (let x = 16; x < 44; x++) d.set([38, 34, 30, 165], (30 * w + x) * 4);
  for (let x = 22; x < 38; x++) d.set([38, 34, 30, 150], (31 * w + x) * 4);
  return { data: d, width: w, height: h } as Rgba;
};

describe("a shadow pool under a library piece", () => {
  it("is not counted in the piece's box", () => {
    const clean = cleanPiece(piece())!;
    expect(coreBox(clean)).toEqual({ x0: 10, y0: 10, x1: 50, y1: 30 });
  });

  it("the placed piece reaches its floor line in its own colour", () => {
    const W = 80, H = 50, target = { x0: 20, y0: 10, x1: 60, y1: 30 };
    const placed = placePiece(cleanPiece(piece())!, target, W, H);
    for (let x = 20; x < 60; x++) {
      const p = 29 * W + x;
      expect(placed.alpha[p]).toBe(1);
      expect(placed.colour.data[p * 4 + 1]).toBeGreaterThan(100); // the sideboard's green, not the pool's dark
    }
    for (let x = 20; x < 60; x++) expect(placed.alpha[30 * W + x]).toBe(0); // nothing below its floor line
  });

  it("an all-solid piece keeps its box", () => {
    const d = new Uint8ClampedArray(w * h * 4);
    for (let y = 5; y < 25; y++) for (let x = 8; x < 40; x++) d.set([200, 200, 200, 255], (y * w + x) * 4);
    expect(coreBox({ data: d, width: w, height: h })).toEqual({ x0: 8, y0: 5, x1: 40, y1: 25 });
  });
});
