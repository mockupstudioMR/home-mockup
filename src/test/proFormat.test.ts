import { describe, expect, it } from "vitest";
import { blackOut, drawPro, layerOnBlack, onBlack } from "@/journey/wallScenes/proLayers";
import type { Rgba } from "@/journey/wallScenes/layers";
import { DEFAULT_WALL, whiteFirst } from "@/journey/wallScenes/runner";
import { paintWall } from "@/journey/wallScenes/wallPaint";
import { composite } from "@/journey/wallScenes/layers";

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


describe("the wall is white by default", () => {
  const item = { id: "walls", title: "Wall colour", group: "walls" as const, current: "terracotta painted wall", mainName: "Terracotta", alts: [
    { name: "Plain white", paint: DEFAULT_WALL, target: "white" }, { name: "Sage wall", paint: "#9BAA8F", target: "sage" },
  ] };
  it("white is the main option, the room's own colour one of the others", () => {
    const w = whiteFirst(item, "#B4503C");
    expect(w.mainName).toBe("Plain white");
    expect(w.alts.map((a) => [a.name, a.paint])).toEqual([["Terracotta", "#B4503C"], ["Sage wall", "#9BAA8F"]]);
  });
  it("a terracotta wall repainted white keeps its light, and a colour lays on it cleanly", () => {
    // a wall darker towards the right (its light), terracotta
    const wallPx = fill((x, y) => (y < 6 ? terracotta.map((v) => Math.round(v * (1 - x * 0.02))) : oak));
    const seeds = { x0: 0, y0: 0, x1: 6, y1: 3 };
    const white = composite(wallPx, paintWall(wallPx, wallM, seeds, DEFAULT_WALL));
    const [l, r] = [px(white, 1, 2), px(white, 18, 2)];
    expect(Math.min(...l)).toBeGreaterThan(200); // white, not terracotta
    expect(Math.abs(l[0] - l[2])).toBeLessThan(15);
    expect(r[0]).toBeLessThan(l[0]); // still darker on the right
    expect(px(white, 5, 8)).toEqual(oak); // the floor untouched
    const sage = drawPro(white, layerOnBlack(paintWall(white, wallM, seeds, "#9BAA8F")));
    expect(Math.abs(px(sage, 1, 2)[1] - 0xaa)).toBeLessThan(25);
  });
});
