import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { keepOffOthers } from "@/journey/library/compose";
import { addedByEdit, proPiece } from "@/journey/wallScenes/proLayers";
import type { Rgba } from "@/journey/wallScenes/layers";

// The "built" method: a sofa (x 10–50, y 8–30) added to the empty room by an edit limited to its silhouette,
// widened. The edit draws it whole, so its layer reaches under the coffee table (x 20–40, y 26–36) added after it,
// in front of it. Like the library's pieces, the layer is kept off the pieces in front, as the 3D room shows them.
const W = 60, H = 40;
const img = (f: (x: number, y: number) => [number, number, number]): Rgba => {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data.set([...f(x, y), 255], (y * W + x) * 4);
  return { data, width: W, height: H };
};
const room = (x: number, y: number): [number, number, number] => (y < 20 ? [214, 204, 190] : [150, 110, 80]);
const before = img(room);
const after = img((x, y) => (x >= 10 && x < 50 && y >= 8 && y < 30 ? [60, 140, 70] : room(x, y)));
const region = new Float32Array(W * H).map((_, p) => { const x = p % W, y = Math.floor(p / W); return x >= 6 && x < 54 && y >= 4 && y < 34 ? 1 : 0; });
const area = { x0: 0, y0: 0, x1: W, y1: H }, core = { x0: 12, y0: 10, x1: 48, y1: 28 };
const sofa = proPiece(after, before, addedByEdit(before, after, region, area), core, area);
// the 3D room's id render: the coffee table in front of the sofa's lower part, the sofa above it
const ids = { data: new Uint16Array(W * H), keys: ["coffee", "sofa"] };
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  if (x >= 20 && x < 40 && y >= 26 && y < 36) ids.data[y * W + x] = 1;
  else if (x >= 10 && x < 50 && y >= 8 && y < 30) ids.data[y * W + x] = 2;
}
const within = new Uint8Array(W * H).map((_, p) => { const x = p % W, y = Math.floor(p / W); return x >= 10 && x < 50 && y >= 8 && y < 30 ? 1 : 0; });
const kept = keepOffOthers(sofa, ids, "sofa", () => true, within);

describe("a built layer kept off the pieces in front of it", () => {
  it("the edit's layer reaches under the coffee table (the overlap the benchmark counted)", () => {
    expect(sofa.alpha[28 * W + 30]).toBe(1);
  });
  it("loses the pixels where the coffee table stands in front, and its shadow there", () => {
    expect(kept.alpha[28 * W + 30]).toBe(0);
    expect(kept.shadow.data[(28 * W + 30) * 4]).toBe(255);
    expect(Array.from(kept.colour.data.slice((28 * W + 30) * 4, (28 * W + 30) * 4 + 3))).toEqual([0, 0, 0]);
  });
  it("keeps the rest of the sofa whole, beside and above the table", () => {
    expect(kept.alpha[15 * W + 30]).toBe(1);
    expect(kept.alpha[28 * W + 12]).toBe(1);
  });
  it("runner.ts's buildUp keeps every standing piece's edit off the pieces in front (not rugs)", () => {
    const src = readFileSync("src/journey/wallScenes/runner.ts", "utf8");
    const build = src.slice(src.indexOf("async function buildUp"), src.indexOf("const mains = new Map<string, Added>()", src.indexOf("async function buildUp")));
    expect(build).toMatch(/standingPiece\(item\.id\)\s*\?\s*\{\s*\.\.\.piece,\s*\.\.\.keepOffOthers\(piece, ids, item\.id, standingPiece, guide\.alone\?\.\[item\.id\]\)/);
    expect(build).toMatch(/standingPiece = \(id: string\) => m\.pieces\.some\(\(p\) => p\.id === id && p\.category !== "rug"\)/);
  });
});
