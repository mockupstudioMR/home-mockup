import { describe, expect, it } from "vitest";
import { fillsPlace } from "@/journey/library/compose";
import { step4Scale } from "@/journey/wallScenes/layerAlgorithm";
import type { Rgba } from "@/journey/wallScenes/layers";

/**
 * Pieces round in plan (a round coffee table, a drum pair, nesting rounds, a pouf) fill their planned place: their
 * library sample is made at the type's typical, longer footprint (an oval, lower table; a pouf at a bench's 3 : 1), and
 * kept in its proportions it left the round piece's place a band short, the sofa behind cut out there: the floor
 * showed through it (layer benchmark: corner A, realistic 97.3 → 99.5, library 97.5 → 99.6).
 */
const W = 100, H = 60;
const solid = (w: number, h: number): Rgba => {
  const r: Rgba = { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
  for (let i = 0; i < r.data.length; i += 4) r.data.set([120, 90, 60, 255], i);
  return r;
};
const count = (a: Float32Array) => a.reduce((n, v) => n + (v >= 0.5 ? 1 : 0), 0);

describe("round pieces fill their planned place", () => {
  it("round, drum-pair and nesting coffee tables and a pouf fill; a rectangular coffee table, a bench and a sofa don't", () => {
    for (const p of [{ category: "table", shape: "round" }, { category: "table", shape: "drums" }, { category: "table", shape: "nest" }, { category: "bench", shape: "pouf" }]) expect(fillsPlace(p)).toBe(true);
    for (const p of [{ category: "table", shape: "rect" }, { category: "table", shape: "kidney" }, { category: "bench", shape: "bench" }, { category: "sofa", shape: "curved" }, { category: "chair", shape: "tub" }, { category: "table" }]) expect(fillsPlace(p)).toBe(false);
  });
  it("box-like pieces still fill, whatever their shape", () => {
    for (const c of ["wardrobe", "shelf", "console", "media", "dining", "desk"]) expect(fillsPlace({ category: c, shape: "x" })).toBe(true);
  });
  it("an oval sample (2 : 1) in a round table's place (square on the picture) fills it, not a band of it", () => {
    const place = { x0: 30, y0: 10, x1: 70, y1: 50 }; // 40 × 40
    const sample = solid(60, 30);
    expect(count(step4Scale(sample, place, W, H, false, undefined, fillsPlace({ category: "table", shape: "round" })).alpha)).toBe(40 * 40);
    expect(count(step4Scale(sample, place, W, H, false, undefined, fillsPlace({ category: "table", shape: "rect" })).alpha)).toBeLessThan(40 * 30);
  });
});
