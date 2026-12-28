import { describe, expect, it } from "vitest";
import { flatIntrusion } from "@/journey/wallScenes/proLayers";
import type { Rgba } from "@/journey/wallScenes/layers";

// a bed (x 20–60, y 10–56) standing on a rug that runs out of the picture's bottom edge; its outline (y 8–59) reaches
// three rows past its foot, onto the rug. In the photo the rug round the bed lies in the bed's soft shadow (0.85),
// right at its foot in its contact shadow (0.72); the empty room shows the rug lit
const W = 80, H = 60;
const FLOOR: [number, number, number] = [150, 110, 80], RUG: [number, number, number] = [122, 114, 140], BED: [number, number, number] = [55, 125, 60];
const fill = (f: (x: number, y: number) => [number, number, number]): Rgba => {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data.set([...f(x, y), 255], (y * W + x) * 4);
  return { data, width: W, height: H };
};
const dark = (c: [number, number, number], k: number) => c.map((v) => Math.round(v * k)) as [number, number, number];
const rug = (x: number, y: number) => y >= 40 && x >= 8 && x < 72;
const bed = (x: number, y: number) => x >= 20 && x < 60 && y >= 10 && y < 57;
const room = (x: number, y: number) => (rug(x, y) ? RUG : FLOOR);
const photo = fill((x, y) => (bed(x, y) ? BED : rug(x, y) ? dark(RUG, x >= 20 && x < 60 ? 0.72 : 0.85) : room(x, y)));
const plate = fill(room);
const mask = (f: (x: number, y: number) => boolean) => { const m = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (f(x, y)) m[y * W + x] = 1; return m; };
const blob = mask((x, y) => x >= 20 && x < 60 && y >= 8);
const surface = mask((_x, y) => y >= 30);
const area = { x0: 0, y0: 0, x1: W, y1: H };
const at = (m: Float32Array, x: number, y: number) => m[y * W + x];

describe("the rug in a piece's shadow at its foot (cut-outs)", () => {
  it("is taken out of the outline although the empty room shows the rug lit and the photo only shows it shaded", () => {
    const out = flatIntrusion(photo, blob, surface, undefined, area, plate);
    for (const y of [57, 58, 59]) for (const x of [21, 40, 58]) expect(at(out, x, y)).toBe(1);
  });
  it("keeps the bed itself", () => {
    const out = flatIntrusion(photo, blob, surface, undefined, area, plate);
    expect(at(out, 40, 56)).toBe(0);
    expect(at(out, 40, 45)).toBe(0);
    expect(at(out, 21, 50)).toBe(0);
  });
});
