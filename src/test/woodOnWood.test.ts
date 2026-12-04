import { describe, expect, it } from "vitest";
import { flatIntrusion } from "@/journey/wallScenes/proLayers";
import type { Rgba } from "@/journey/wallScenes/layers";

// a wooden cabinet (x 20–60, y 10–50) standing on a wooden floor (y ≥ 40); its lower front, in shadow, is in the
// floor's colours, its upper part is lighter wood
const W = 80, H = 64;
const noise = (x: number, y: number) => ((x * 73856093) ^ (y * 19349663)) % 9 - 4;
const floor = (x: number, y: number): [number, number, number] => [150 + noise(x, y), 110 + noise(y, x), 80 + noise(x + 3, y)];
const fill = (f: (x: number, y: number) => [number, number, number]): Rgba => {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data.set([...f(x, y), 255], (y * W + x) * 4);
  return { data, width: W, height: H };
};
const wall: [number, number, number] = [214, 204, 190];
const room = (x: number, y: number) => (y >= 40 ? floor(x, y) : wall);
const cabinet = (x: number, y: number) => x >= 20 && x < 60 && y >= 10 && y < 50;
// the front's lower part (y ≥ 38) is close to the floor's colours
const photo = fill((x, y) => (cabinet(x, y) ? (y >= 38 ? [146 + noise(x, y), 108, 82] : [190, 150, 110]) : room(x, y)));
const plate = fill(room);
const mask = (f: (x: number, y: number) => boolean) => { const m = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (f(x, y)) m[y * W + x] = 1; return m; };
// the outline as segmentation gives it: a pixel or two past the cabinet
const blob = mask((x, y) => x >= 18 && x < 62 && y >= 8 && y < 52);
const surface = mask((x, y) => y >= 40);
const area = { x0: 4, y0: 2, x1: 76, y1: 62 };

describe("a wooden piece on a wooden floor", () => {
  const out = flatIntrusion(photo, blob, surface, undefined, area, plate);
  it("keeps its lower part, a band across its whole width, as its own", () => {
    for (const y of [40, 44, 48]) expect(out[y * W + 40]).toBe(0);
  });
  it("still loses the floor in the outline's rim below it", () => {
    expect(out[51 * W + 40]).toBe(1);
  });
});
