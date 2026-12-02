import { describe, expect, it } from "vitest";
import { blackOut, drawPro, layerOnBlack, onBlack } from "@/journey/wallScenes/proLayers";
import type { Rgba } from "@/journey/wallScenes/layers";

const W = 20, H = 10;
const fill = (f: (x: number, y: number) => number[]): Rgba => {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data.set([...f(x, y), 255].slice(0, 4), (y * W + x) * 4);
  return { data, width: W, height: H };
};
const px = (img: Rgba, x: number, y: number) => Array.from(img.data.slice((y * W + x) * 4, (y * W + x) * 4 + 3));
const terracotta = [180, 80, 60], oak = [150, 110, 80], navy = [30, 40, 70];
// the empty room: a terracotta wall over an oak floor (rows 6–9)
const plate = fill((_, y) => (y >= 6 ? oak : terracotta));
const floor = new Float32Array(W * H).map((_, p) => (Math.floor(p / W) >= 6 ? 1 : 0));
const wallM = new Float32Array(W * H).map((_, p) => (Math.floor(p / W) < 6 ? 1 : 0));

describe("layers in Generator PRO's format", () => {
  it("the empty room has a black floor, and the floor layer is the floor carved on black", () => {
    const bg = blackOut(plate, floor);
    expect(px(bg, 3, 8)).toEqual([0, 0, 0]);
    expect(px(bg, 3, 2)).toEqual(terracotta);
    const f = onBlack(plate, floor);
    expect(px(f.colour, 3, 2)).toEqual([0, 0, 0]); // everything but the floor is black
    expect(px(f.colour, 3, 8)).toEqual(oak);
    expect(Array.from(f.colour.data.filter((_, i) => i % 4 === 3)).every((a) => a === 255)).toBe(true); // opaque, no see-through
    expect(px(f.shadow, 3, 8)).toEqual([0, 0, 0]);
    expect(px(f.shadow, 3, 2)).toEqual([255, 255, 255]);
    const drawn = drawPro(bg, f);
    for (const [x, y] of [[3, 8], [3, 2], [19, 9]]) expect(px(drawn, x, y)).toEqual(px(plate, x, y)); // the room, whole again
  });

  it("a darker wall colour shows over a lighter wall (its shadow blacks the old wall out first)", () => {
    const painted = fill((_, y) => (y < 6 ? [...navy, 255] : [0, 0, 0, 0]));
    const l = layerOnBlack(painted);
    const drawn = drawPro(plate, l);
    expect(px(drawn, 5, 3)).toEqual(navy);
    expect(px(drawn, 5, 8)).toEqual(oak); // the floor untouched
    expect(px(onBlack(plate, wallM).colour, 5, 8)).toEqual([0, 0, 0]);
  });
});
