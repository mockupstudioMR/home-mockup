import { describe, expect, it } from "vitest";
import { coreBox, mendNotches, opaqueBox, placePiece } from "@/journey/library/compose";
import type { Rgba } from "@/journey/wallScenes/layers";

/**
 * An AI-made piece's edge is rough: stray pixels just outside it, pixels nibbled out of it. Stray pixels made its
 * opaque box 1 px too big on every side, so stretched to its place the piece came out 1 px short all round, and the
 * nibbles let the room (and the piece's own shadow) through: a dark ragged rim (layer benchmark, realistic 93.8 →
 * 94.27 on 14 Dec 2026).
 */
const rect = (w: number, h: number, x0: number, y0: number, x1: number, y1: number): Rgba => {
  const r: Rgba = { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) r.data.set([120, 90, 60, 255], (y * w + x) * 4);
  return r;
};
const set = (r: Rgba, x: number, y: number) => r.data.set([120, 90, 60, 255], (y * r.width + x) * 4);

describe("a piece's rough edge", () => {
  it("a sparse fringe of stray pixels is not part of the piece's box", () => {
    const img = rect(40, 30, 10, 5, 30, 25);
    // a few stray pixels 1 px outside each side (well under a third of the side)
    for (const x of [12, 20, 27]) { set(img, x, 4); set(img, x, 25); }
    for (const y of [8, 17]) { set(img, 9, y); set(img, 30, y); }
    expect(opaqueBox(img)).toEqual({ x0: 9, y0: 4, x1: 31, y1: 26 });
    expect(coreBox(img)).toEqual({ x0: 10, y0: 5, x1: 30, y1: 25 });
  });

  it("a real thin edge (chair legs, a rounded top) stays in the box", () => {
    const img = rect(40, 30, 10, 5, 30, 20);
    for (let y = 20; y < 26; y++) for (const x of [10, 11, 28, 29]) set(img, x, y); // two legs
    expect(coreBox(img)).toEqual(opaqueBox(img));
  });

  it("so the piece fills its place, with no rim of room round it", () => {
    const img = rect(40, 30, 10, 5, 30, 25);
    for (const x of [12, 20, 27]) { set(img, x, 4); set(img, x, 25); }
    const place = { x0: 5, y0: 5, x1: 45, y1: 45 };
    const { alpha } = placePiece(img, place, 50, 50, false, undefined, false);
    for (const [x, y] of [[5, 20], [44, 20], [25, 5], [25, 44]]) expect(alpha[y * 50 + x]).toBe(1);
  });

  it("notches nibbled out of its edge are mended inside its 3D outline, and a straight edge never grows", () => {
    const W = 30, H = 20, own = new Uint8Array(W * H);
    for (let y = 2; y < 18; y++) for (let x = 2; x < 28; x++) own[y * W + x] = 1;
    const colour: Rgba = { data: new Uint8ClampedArray(W * H * 4), width: W, height: H }, alpha = new Float32Array(W * H);
    for (let y = 5; y < 15; y++) for (let x = 5; x < 25; x++) { alpha[y * W + x] = 1; colour.data.set([200, 100, 50, 255], (y * W + x) * 4); }
    alpha[5 * W + 10] = 0; alpha[5 * W + 16] = 0; alpha[9 * W + 5] = 0; // nibbles on the top and left edges
    const m = mendNotches({ colour, alpha }, own, W, H);
    expect(m.alpha[5 * W + 10]).toBe(1);
    expect(m.alpha[5 * W + 16]).toBe(1);
    expect(m.alpha[9 * W + 5]).toBe(1);
    expect(Array.from(m.colour.data.slice((5 * W + 10) * 4, (5 * W + 10) * 4 + 3))).toEqual([200, 100, 50]);
    expect(m.alpha[4 * W + 12]).toBe(0); // the row above a straight edge
    expect(m.alpha[9 * W + 4]).toBe(0);
    // outside its 3D outline a notch stays open (a gap the piece really has)
    const none = mendNotches({ colour, alpha }, new Uint8Array(W * H), W, H);
    expect(none.alpha[5 * W + 10]).toBe(0);
  });
});
