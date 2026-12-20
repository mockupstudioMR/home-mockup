import { describe, expect, it } from "vitest";
import { FILLS_PLACE } from "@/journey/library/compose";
import { step4Scale } from "@/journey/wallScenes/layerAlgorithm";
import type { Rgba } from "@/journey/wallScenes/layers";

/**
 * Box-like pieces (bookcase, sideboard, TV unit, wardrobe, dining table, desk) fill their planned place; the others
 * keep their photo's proportions (up to MAX_STRETCH). Kept in proportion, a typical-size wardrobe or bookcase sample in
 * a longer plan left half its place empty (layer benchmark: realistic 95.0 → 99.6, library 95.3 → 99.4).
 */
const W = 100, H = 60;
const solid = (w: number, h: number): Rgba => {
  const r: Rgba = { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
  for (let i = 0; i < r.data.length; i += 4) r.data.set([120, 90, 60, 255], i);
  return r;
};
const count = (a: Float32Array) => a.reduce((n, v) => n + (v >= 0.5 ? 1 : 0), 0);

describe("box-like pieces fill their planned place", () => {
  const place = { x0: 10, y0: 10, x1: 90, y1: 50 }; // 80 × 40; the photo is square: 2× off
  it("a wardrobe, bookcase, sideboard, TV unit, dining table and desk are box-like; sofas, chairs, beds are not", () => {
    for (const c of ["wardrobe", "shelf", "console", "media", "dining", "desk"]) expect(FILLS_PLACE.has(c)).toBe(true);
    for (const c of ["sofa", "chair", "dchair", "bed", "lamp", "plant", "table"]) expect(FILLS_PLACE.has(c)).toBe(false);
  });
  it("filling: the whole place is the piece", () => {
    expect(count(step4Scale(solid(40, 40), place, W, H, false, undefined, true).alpha)).toBe(80 * 40);
  });
  it("not filling: the photo keeps its proportions (up to 25% stretch), part of the place left open", () => {
    expect(count(step4Scale(solid(40, 40), place, W, H).alpha)).toBe(50 * 40);
  });
});
