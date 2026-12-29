import { describe, expect, it } from "vitest";
import { drawPro, shareShadows } from "@/journey/wallScenes/proLayers";
import type { Rgba } from "@/journey/wallScenes/layers";

const grey = (vals: number[]): Rgba => {
  const data = new Uint8ClampedArray(vals.length * 4);
  vals.forEach((v, p) => data.set([v, v, v, 255], p * 4));
  return { data, width: vals.length, height: 1 };
};
const black = (n: number): Rgba => { const d = new Uint8ClampedArray(n * 4); for (let p = 0; p < n; p++) d[p * 4 + 3] = 255; return { data: d, width: n, height: 1 }; };

describe("shareShadows: cut-outs' shadows where they meet", () => {
  it("two shadows over the same floor darken it as the photo does, not twice", () => {
    // pixel 0: only the table's shadow; pixel 1: table's and chair's shadow meet (the photo: 0.5 of the room)
    const table = grey([128, 128, 255, 0]), chair = grey([255, 128, 128, 255]);
    shareShadows([table, chair]);
    expect(table.data[0]).toBe(128); // alone: as it was
    expect(chair.data[8]).toBe(128);
    const room = grey([200, 200, 200, 200]);
    const out = drawPro(drawPro(room, { shadow: table, colour: black(4) }), { shadow: chair, colour: black(4) });
    expect(Math.abs(out.data[4] - 100)).toBeLessThanOrEqual(2); // 200 × 0.5, not 200 × 0.25
  });

  it("splits by each layer's own darkening and leaves a piece's own pixels alone", () => {
    const a = grey([64, 0]), b = grey([191, 128]), c = grey([255, 90]);
    shareShadows([a, b, c]);
    const prod = (a.data[0] / 255) * (b.data[0] / 255);
    expect(Math.abs(prod - 64 / 255)).toBeLessThan(0.02);
    expect(a.data[0]).toBeLessThan(b.data[0]); // the deeper shadow keeps the larger share
    expect(c.data[0]).toBe(255);
    expect([a.data[4], b.data[4], c.data[4]]).toEqual([0, 128, 90]); // a is its piece there: untouched
  });
});
