import { describe, expect, it } from "vitest";
import { addedByEdit, drawPro, pasteRegion, proPiece } from "@/journey/wallScenes/proLayers";
import type { Rgba } from "@/journey/wallScenes/layers";

const W = 80, H = 60;
const fill = (f: (x: number, y: number) => number[]): Rgba => {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data.set([...f(x, y).map((v) => Math.max(0, Math.min(255, Math.round(v)))), 255], (y * W + x) * 4);
  return { data, width: W, height: H };
};
const px = (img: Rgba, x: number, y: number) => Array.from(img.data.slice((y * W + x) * 4, (y * W + x) * 4 + 3));
const grain = (x: number, y: number) => 8 * Math.sin((x + y * 0.3) * 1.3);
// the empty room: a white wall over an oak floor with a grain
const room = (x: number, y: number, shift = 0) => (y < 30 ? [236, 232, 224] : [150 + grain(x + shift, y), 112 + grain(x + shift, y), 80 + grain(x + shift, y)]);
const empty = fill((x, y) => room(x, y));
const box = (x0: number, y0: number, x1: number, y1: number) => ({ x0, y0, x1, y1 });
const inChair = (x: number, y: number) => (x >= 30 && x < 50 && y >= 22 && y < 40) || (y >= 40 && y < 50 && (x === 31 || x === 32 || x === 47 || x === 48));
const blue = [70, 90, 150];
// the edit put a chair in, with a soft shadow on the floor under it, and redrew the floor's grain a pixel off
const after = fill((x, y) => {
  if (inChair(x, y)) return blue;
  const r = room(x, y, 1);
  return y >= 48 && y < 52 && x >= 28 && x < 52 ? r.map((v) => v * 0.6) : r;
});
// the region the edit could change: the chair's 3D silhouette, widened
const region = new Float32Array(W * H).map((_, p) => { const x = p % W, y = Math.floor(p / W); return x >= 24 && x < 56 && y >= 16 && y < 56 ? 1 : 0; });

describe("layers built up one piece at a time", () => {
  it("finds what the edit added: the chair whole, legs too, not the shadow or the redrawn grain", () => {
    const m = addedByEdit(empty, after, region, box(0, 0, W, H));
    let wrong = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!!m[y * W + x] !== inChair(x, y)) wrong++;
    expect(wrong).toBe(0);
  });
  it("makes a PRO layer of it that rebuilds the picture over the empty room, shadow included", () => {
    const m = addedByEdit(empty, after, region, box(0, 0, W, H));
    const piece = proPiece(after, empty, m, box(32, 24, 48, 46), box(20, 12, 60, 58));
    const drawn = drawPro(empty, piece);
    expect(px(drawn, 40, 30)).toEqual(blue);
    expect(px(drawn, 31, 45)).toEqual(blue); // a leg
    expect(px(drawn, 33, 50)[0]).toBeLessThan(px(empty, 33, 50)[0] * 0.8); // the shadow under its legs
    expect(px(drawn, 10, 50)).toEqual(px(empty, 10, 50)); // the room away from it untouched
    expect(px(drawn, 40, 10)).toEqual(px(empty, 40, 10));
  });
  it("only the region is taken from the edit: the rest of the picture stays as it was", () => {
    const next = pasteRegion(empty, after, region);
    expect(px(next, 40, 30)).toEqual(blue);
    expect(px(next, 70, 50)).toEqual(px(empty, 70, 50));
  });
});

describe("what an edit added: the threshold follows the edit's own noise", () => {
  // a table whose colour is near the oak floor's (28 apart at most, the grain brings it to 20), added with a clean edit
  const near = [178, 120, 104];
  const inTable = (x: number, y: number) => x >= 30 && x < 50 && y >= 34 && y < 46;
  const clean = fill((x, y) => (inTable(x, y) ? near.map((v, c) => v + ((x * 7 + y * 3 + c) % 5) - 2) : room(x, y)));
  it("a clean edit keeps a piece in nearly the floor's colour whole", () => {
    const m = addedByEdit(empty, clean, region, box(0, 0, W, H));
    let lost = 0, extra = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = y * W + x; if (inTable(x, y) && !m[p]) lost++; if (!inTable(x, y) && m[p]) extra++; }
    expect(lost).toBe(0);
    expect(extra).toBe(0);
  });
  it("a noisy edit (the room round the piece redrawn ±12) takes none of that room", () => {
    const noisy = fill((x, y) => {
      if (inTable(x, y)) return blue;
      const r = room(x, y), n = ((x * 13 + y * 7) % 25) - 12;
      return x >= 24 && x < 56 && y >= 16 && y < 56 ? r.map((v) => v + n) : r;
    });
    const m = addedByEdit(empty, noisy, region, box(0, 0, W, H));
    let lost = 0, extra = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = y * W + x; if (inTable(x, y) && !m[p]) lost++; if (!inTable(x, y) && m[p]) extra++; }
    expect(lost).toBe(0);
    expect(extra).toBe(0);
  });
});

describe("what an edit added: a piece a shade darker than the floor isn't its shadow", () => {
  // a walnut cabinet on the oak floor: about 0.8× as bright, but bluer than the oak darkened (a different wood)
  const inCab = (x: number, y: number) => x >= 30 && x < 50 && y >= 34 && y < 50;
  const withCab = fill((x, y) => {
    const r = room(x, y);
    if (inCab(x, y)) return [r[0] * 0.75, r[1] * 0.82, r[2] * 0.93];
    return y >= 50 && y < 53 && x >= 28 && x < 52 ? r.map((v) => v * 0.6) : r; // its real shadow, the oak's own hue
  });
  it("keeps the cabinet whole and still leaves its shadow out", () => {
    const m = addedByEdit(empty, withCab, region, box(0, 0, W, H));
    let lost = 0, shadow = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = y * W + x; if (inCab(x, y) && !m[p]) lost++; if (y >= 51 && y < 53 && m[p]) shadow++; }
    expect(lost).toBeLessThan(20); // of 320 (a few at its corners)
    expect(shadow).toBe(0);
  });
});

describe("what an edit added: a chair in front of a desk of its colour, in a deep contact shadow", () => {
  const green = [60, 100, 72];
  const inDesk = (x: number, y: number) => x >= 20 && x < 60 && y >= 20 && y < 26;
  const inChair = (x: number, y: number) => x >= 32 && x < 48 && y >= 26 && y < 46;
  // the desk (behind) is already in; its bottom edge runs right above the chair's top
  const withDesk = fill((x, y) => (inDesk(x, y) ? green.map((v) => v + 4) : room(x, y)));
  const withChair = fill((x, y) => {
    if (inDesk(x, y)) return green.map((v) => v + 4);
    if (inChair(x, y)) return green;
    const r = room(x, y);
    return y >= 46 && y < 49 && x >= 30 && x < 50 ? r.map((v) => v * 0.35) : r; // a deep shadow where it stands
  });
  const chairRegion = new Float32Array(W * H).map((_, p) => { const x = p % W, y = Math.floor(p / W); return x >= 28 && x < 52 && y >= 22 && y < 52 ? 1 : 0; });
  it("keeps the chair's top strip next to the desk, and leaves the deep shadow to the shadow image", () => {
    const m = addedByEdit(withDesk, withChair, chairRegion, box(0, 0, W, H));
    let top = 0, shadow = 0;
    for (let x = 32; x < 48; x++) for (let y = 26; y < 28; y++) if (m[y * W + x]) top++;
    for (let y = 46; y < 49; y++) for (let x = 30; x < 50; x++) if (m[y * W + x]) shadow++;
    expect(top).toBe(32);
    expect(shadow).toBe(0);
  });
});
