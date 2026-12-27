import { describe, expect, it } from "vitest";
import { notPieceMask } from "@/journey/wallScenes/proLayers";
import type { Rgba } from "@/journey/wallScenes/layers";

// an etagère (x 20–60, y 10–56) on a straight-on wall that runs to the picture's bottom edge: two legs (x 20–22 and
// 58–60), its bottom shelf at y 48–51, and under it (y 52–59) the wall in its contact shadow, evenly darkened
const W = 80, H = 60;
const WALL: [number, number, number] = [161, 153, 143];
const fill = (f: (x: number, y: number) => [number, number, number]): Rgba => {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data.set([...f(x, y), 255], (y * W + x) * 4);
  return { data, width: W, height: H };
};
const leg = (x: number, y: number) => y >= 10 && ((x >= 20 && x < 22) || (x >= 58 && x < 60));
const shelf = (x: number, y: number) => x >= 20 && x < 60 && ((y >= 10 && y < 13) || (y >= 48 && y < 52));
const piece = (x: number, y: number) => leg(x, y) || shelf(x, y);
const under = (x: number, y: number) => x >= 22 && x < 58 && y >= 52;
const dark = (k: number) => WALL.map((v) => Math.round(v * k)) as [number, number, number];
const mask = (f: (x: number, y: number) => boolean) => { const m = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (f(x, y)) m[y * W + x] = 1; return m; };
const blob = mask((x, y) => x >= 18 && x < 62 && y >= 8);
const wall = mask((x, y) => !piece(x, y));
const surface = new Float32Array(W * H);
const anyPiece = new Uint8Array(blob.map((v) => (v >= 0.5 ? 1 : 0)));
const area = { x0: 2, y0: 2, x1: 78, y1: 60 };
const plate = fill(() => WALL);
const at = (m: Float32Array, x: number, y: number) => m[y * W + x];

describe("the wall in a piece's contact shadow (cut-outs)", () => {
  it("is taken out under a raised bottom shelf, enclosed by the legs, down to the picture's edge", () => {
    const photo = fill((x, y) => (piece(x, y) ? [70, 100, 76] : under(x, y) ? dark(0.66) : WALL));
    const out = notPieceMask(photo, plate, blob, area, wall, { flat: true, surface, anyPiece });
    expect(at(out, 40, 59)).toBe(1); // the darkened wall on the bottom edge
    expect(at(out, 40, 53)).toBe(1); // right under the shelf
    expect(at(out, 40, 50)).toBe(0); // the bottom shelf
    expect(at(out, 21, 55)).toBe(0); // a leg
  });
  it("never takes the piece's own pixels, even when they are the wall's colour darkened", () => {
    const photo = fill((x, y) => (piece(x, y) ? dark(0.6) : under(x, y) ? dark(0.66) : WALL));
    const out = notPieceMask(photo, plate, blob, area, wall, { flat: true, surface, anyPiece });
    expect(at(out, 40, 50)).toBe(0);
    expect(at(out, 21, 55)).toBe(0);
  });
});
