import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { keepOffOthers } from "@/journey/library/compose";
import { proPiece } from "@/journey/wallScenes/proLayers";
import type { Rgba } from "@/journey/wallScenes/layers";

// The cut-out method: a round table (x 10–50, y 8–30) cut out of the photo with a segmentation outline that also
// takes in the chair standing in front of it (x 24–36, y 22–38). Like built and library pieces, the cut-out is kept
// off the pieces in front of it, as the 3D room's id render shows them: no table pixels, no table shadow on the chair.
const W = 60, H = 40;
const img = (f: (x: number, y: number) => [number, number, number]): Rgba => {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data.set([...f(x, y), 255], (y * W + x) * 4);
  return { data, width: W, height: H };
};
const room = (_x: number, y: number): [number, number, number] => (y < 20 ? [214, 204, 190] : [150, 110, 80]);
const inChair = (x: number, y: number) => x >= 24 && x < 36 && y >= 22 && y < 38;
const inTable = (x: number, y: number) => x >= 10 && x < 50 && y >= 8 && y < 30;
const plate = img(room);
const photo = img((x, y) => (inChair(x, y) ? [180, 90, 120] : inTable(x, y) ? [60, 140, 70] : room(x, y)));
// the outline is rough: it covers the table and the chair's top in front of it
const outline = new Float32Array(W * H).map((_, p) => { const x = p % W, y = Math.floor(p / W); return inTable(x, y) || (inChair(x, y) && y < 32) ? 1 : 0; });
const area = { x0: 0, y0: 0, x1: W, y1: H }, core = { x0: 12, y0: 10, x1: 48, y1: 28 };
const table = proPiece(photo, plate, outline, core, area);
const ids = { data: new Uint16Array(W * H), keys: ["chair", "table"] };
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) ids.data[y * W + x] = inChair(x, y) ? 1 : inTable(x, y) ? 2 : 0;
const within = new Uint8Array(W * H).map((_, p) => (inTable(p % W, Math.floor(p / W)) ? 1 : 0));
const kept = keepOffOthers(table, ids, "table", () => true, within);

describe("a cut-out kept off the pieces in front of it", () => {
  it("the cut-out carries the chair in front (the overlap the benchmark counted)", () => {
    expect(table.alpha[26 * W + 30]).toBe(1);
  });
  it("loses the chair's pixels and its shadow on the chair", () => {
    expect(kept.alpha[26 * W + 30]).toBe(0);
    expect(kept.shadow.data[(26 * W + 30) * 4]).toBe(255);
  });
  it("keeps the table whole beside and above the chair", () => {
    expect(kept.alpha[15 * W + 30]).toBe(1);
    expect(kept.alpha[26 * W + 14]).toBe(1);
  });
  it("runner.ts keeps a standing piece's cut-out off the pieces in front (not rugs)", () => {
    const src = readFileSync("src/journey/wallScenes/runner.ts", "utf8");
    expect(src).toMatch(/cutOut && guide\.ids && isStanding\(item\.id\) \? \{ \.\.\.cutOut, \.\.\.keepOffOthers\(cutOut, guide\.ids, item\.id, isStanding, guide\.alone\?\.\[item\.id\]\) \}/);
  });
});
