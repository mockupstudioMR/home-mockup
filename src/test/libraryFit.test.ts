import { describe, expect, it } from "vitest";
import { alignProfiles, placePiece } from "@/journey/library/compose";
import type { Rgba } from "@/journey/wallScenes/layers";

/**
 * A library piece is the type's sample at its typical size, seen by the library camera. Stretched evenly to a room
 * piece of another size or seen at another angle, its top came out too thick and its legs off their place (library
 * dining B, bedroom C at 95–96). Placed with the piece's whole 3D outline, its rows and columns line up with it.
 */
const W = 80, H = 60;

// the sample: a 40 × 40 table, its top the upper 14 rows (35%), legs 4 px wide, inset 2 px from its sides
const sample: Rgba = { data: new Uint8ClampedArray(40 * 40 * 4), width: 40, height: 40 };
for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) {
  const top = y < 14, leg = (x >= 2 && x < 6) || (x >= 34 && x < 38);
  if (top || leg) sample.data.set(top ? [200, 60, 60, 255] : [60, 60, 200, 255], (y * 40 + x) * 4);
}
// the room's table at x 10–70, y 10–50: a thinner top (rows 10–20, 25%: within the fit's 12% reach) and legs inset at x 16–20 and 60–64
const target = { x0: 10, y0: 10, x1: 70, y1: 50 };
const shape = new Uint8Array(W * H);
for (let y = 10; y < 50; y++) for (let x = 10; x < 70; x++) if (y < 20 || (x >= 16 && x < 20) || (x >= 60 && x < 64)) shape[y * W + x] = 1;

const wrongIn = (alpha: Float32Array) => {
  let n = 0;
  for (let p = 0; p < W * H; p++) if ((alpha[p] >= 0.5) !== (shape[p] === 1)) n++;
  return n;
};

describe("a library piece lined up with its shape in the 3D room", () => {
  it("its top and legs land where the 3D room has them", () => {
    // filling the place (proportions not kept: 1.5× wider than the sample, past MAX_STRETCH)
    const even = placePiece(sample, target, W, H, false, undefined, false);
    const fitted = placePiece(sample, target, W, H, false, shape, false);
    // a third of the even stretch's misses (a quarter before 14 Dec: the warp is now kept smooth, 0.4–2.5× the even
    // pace, so it no longer repeats and skips rows: no stair-steps on real pieces)
    expect(wrongIn(fitted.alpha)).toBeLessThan(wrongIn(even.alpha) / 2.5);
    expect(fitted.alpha[25 * W + 40]).toBe(0); // under the thin top: floor, not the sample's thick top
    expect(fitted.alpha[30 * W + 17]).toBe(1); // the left leg, inset
    expect(fitted.alpha[30 * W + 11]).toBe(0); // not at the box's edge, where the even stretch put it
    expect(Array.from(fitted.colour.data.slice((14 * W + 40) * 4, (14 * W + 40) * 4 + 3))).toEqual([200, 60, 60]);
  });
  it("mirrored, the legs still land on the 3D room's legs", () => {
    const fitted = placePiece(sample, target, W, H, true, shape, false);
    expect(fitted.alpha[30 * W + 62]).toBe(1);
    expect(fitted.alpha[30 * W + 68]).toBe(0);
  });
  it("without a shape, or with matching profiles, it is the even stretch", () => {
    const flat = Array.from({ length: 50 }, () => 0.7);
    const g = alignProfiles(flat, flat);
    for (const t of [0.1, 0.33, 0.5, 0.8]) expect(g(t)).toBeCloseTo(t, 2);
    const a = placePiece(sample, target, W, H).alpha, b = placePiece(sample, target, W, H, false, undefined).alpha;
    expect(Array.from(b)).toEqual(Array.from(a));
  });
});
