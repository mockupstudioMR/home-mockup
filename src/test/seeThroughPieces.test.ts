import { describe, expect, it } from "vitest";
import { addedByEdit, proPiece } from "@/journey/wallScenes/proLayers";
import type { Rgba } from "@/journey/wallScenes/layers";

const W = 60, H = 60, AREA = { x0: 0, y0: 0, x1: W, y1: H };
type C = [number, number, number];
const WALL: C = [214, 204, 190];
const paint = (f: (x: number, y: number) => C): Rgba => {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data.set([...f(x, y), 255], (y * W + x) * 4);
  return { data, width: W, height: H };
};
const at = (x: number, y: number) => y * W + x;
const room = paint(() => WALL);

describe("the room seen through a piece", () => {
  // a chair's back: a frame 4 px thick round an opening
  const frame = (x: number, y: number) => x >= 15 && x < 45 && y >= 15 && y < 45 && !(x >= 19 && x < 41 && y >= 19 && y < 41);
  const outline = Float32Array.from({ length: W * H }, (_, p) => (frame(p % W, Math.floor(p / W)) ? 1 : 0));

  it("the old wall in a chair back's opening doesn't travel with the chair", () => {
    const photo = paint((x, y) => (frame(x, y) ? [90, 60, 120] : WALL));
    const { alpha } = proPiece(photo, room, outline, { x0: 14, y0: 14, x1: 46, y1: 46 }, AREA);
    expect(alpha[at(30, 30)]).toBe(0);
    expect(alpha[at(17, 30)]).toBe(1);
  });

  it("nor when the opening is in the chair's own shade", () => {
    const photo = paint((x, y) => (frame(x, y) ? [90, 60, 120] : x >= 15 && x < 45 && y >= 15 && y < 45 ? [171, 163, 152] : WALL));
    expect(proPiece(photo, room, outline, { x0: 14, y0: 14, x1: 46, y1: 46 }, AREA).alpha[at(30, 30)]).toBe(0);
  });

  it("a cushion near the wall's colour, missed by the outline, stays", () => {
    const photo = paint((x, y) => (frame(x, y) ? [90, 60, 120] : x >= 15 && x < 45 && y >= 15 && y < 45 ? [220, 196, 176] : WALL));
    expect(proPiece(photo, room, outline, { x0: 14, y0: 14, x1: 46, y1: 46 }, AREA).alpha[at(30, 30)]).toBe(1);
  });
});

describe("thin dark parts against a shadow", () => {
  const region = new Float32Array(W * H).fill(1);
  // the wall evenly darkened: by colour alone, a shadow
  const dark = (k: number): C => [WALL[0] * k, WALL[1] * k, WALL[2] * k];

  it("a shelf's thin dark post is the piece", () => {
    const added = addedByEdit(room, paint((x, y) => (x === 30 && y >= 10 && y < 50 ? dark(0.4) : WALL)), region, AREA);
    expect(added[at(30, 30)]).toBe(1);
    expect(added[at(28, 30)]).toBe(0);
  });

  it("so is a board between two posts, but not the thin contact shadow under a foot", () => {
    const post = (x: number, y: number) => (x === 15 || x === 45) && y >= 10 && y < 50;
    const shelf = addedByEdit(room, paint((x, y) => (post(x, y) || (y === 30 && x > 15 && x < 45) ? dark(0.4) : WALL)), region, AREA);
    expect(shelf[at(30, 30)]).toBe(1);
    const foot = addedByEdit(room, paint((x, y) => (x >= 20 && x < 40 && y < 40 ? [60, 100, 160] : y >= 40 && y < 42 && x >= 14 && x < 46 ? dark(0.4) : WALL)), region, AREA);
    expect([14, 16, 18, 30, 42, 44].map((x) => foot[at(x, 40)])).toEqual([0, 0, 0, 0, 0, 0]);
    expect(foot[at(30, 30)]).toBe(1);
  });

  it("a soft shadow, and a wide even one, are not", () => {
    const soft = addedByEdit(room, paint((x) => dark(1 - 0.6 * Math.exp(-(((x - 30) / 8) ** 2)))), region, AREA);
    expect(soft.some((v) => v > 0)).toBe(false);
    const wide = addedByEdit(room, paint((x) => (x >= 20 && x < 40 ? dark(0.5) : WALL)), region, AREA);
    expect(wide.some((v) => v > 0)).toBe(false);
  });
});
