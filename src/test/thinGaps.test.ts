import { describe, expect, it } from "vitest";
import { mendNotches } from "@/journey/library/compose";
import type { Rgba } from "@/journey/wallScenes/layers";

/**
 * The AI's rough edge nibbles a pole or leg one or two pixels wide all the way through: a floor lamp's stem came out
 * dashed on the wall, the room showing through the breaks (layer benchmark, realistic suite B, 26 Dec 2026). Breaks
 * of up to 24 px along a thin part of the 3D outline are now closed, the colour running from one end to the other;
 * a gap the 3D outline has stays open.
 */
const W = 30, H = 40;
const layer = () => ({ colour: { data: new Uint8ClampedArray(W * H * 4), width: W, height: H } as Rgba, alpha: new Float32Array(W * H) });
const box = (m: Uint8Array, x0: number, y0: number, x1: number, y1: number) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) m[y * W + x] = 1; return m; };
const paint = (l: ReturnType<typeof layer>, p: number, v: number) => { l.alpha[p] = 1; l.colour.data[p * 4] = l.colour.data[p * 4 + 1] = l.colour.data[p * 4 + 2] = v; };

describe("breaks in a thin part", () => {
  it("a lamp's stem broken by the rough edge is whole again, its colour running between the ends", () => {
    const own = box(new Uint8Array(W * H), 15, 2, 16, 38), l = layer(); // a stem 1 px wide
    for (let y = 2; y < 38; y++) if (y < 10 || y > 14) paint(l, y * W + 15, y < 10 ? 100 : 200); // broken at 10–14
    const m = mendNotches(l, own, W, H);
    for (let y = 2; y < 38; y++) expect(m.alpha[y * W + 15]).toBe(1);
    const mid = m.colour.data[(12 * W + 15) * 4];
    expect(mid).toBeGreaterThan(100);
    expect(mid).toBeLessThan(200);
  });

  it("a level rail two pixels thick is bridged too", () => {
    const own = box(new Uint8Array(W * H), 2, 20, 28, 22), l = layer();
    for (let x = 2; x < 28; x++) for (const y of [20, 21]) if (x < 12 || x > 15) paint(l, y * W + x, 150);
    const m = mendNotches(l, own, W, H);
    for (let x = 2; x < 28; x++) for (const y of [20, 21]) expect(m.alpha[y * W + x]).toBe(1);
  });

  it("a break longer than 24 px, a gap the 3D outline has, and a wide part stay as they are", () => {
    const own = new Uint8Array(W * H), l = layer();
    box(own, 5, 2, 6, 38); // a thin leg broken over 26 px
    for (let y = 2; y < 38; y++) if (y < 7 || y >= 33) paint(l, y * W + 5, 120);
    box(own, 10, 2, 11, 15); box(own, 10, 20, 11, 38); // two legs, a real gap between them (not in the outline)
    for (let y = 2; y < 38; y++) if (y < 15 || y >= 20) paint(l, y * W + 10, 120);
    box(own, 18, 2, 28, 38); // a wide part: a missing band across it is the shape's business, not a break
    for (let y = 2; y < 38; y++) for (let x = 18; x < 28; x++) if (y < 16 || y >= 22) paint(l, y * W + x, 120);
    const m = mendNotches(l, own, W, H);
    for (let y = 9; y < 31; y++) expect(m.alpha[y * W + 5]).toBe(0);
    for (let y = 15; y < 20; y++) expect(m.alpha[y * W + 10]).toBe(0);
    for (let y = 17; y < 21; y++) expect(m.alpha[y * W + 23]).toBe(0);
  });
});
