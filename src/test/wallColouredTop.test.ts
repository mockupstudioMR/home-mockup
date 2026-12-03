import { describe, expect, it } from "vitest";
import { notPieceMask } from "@/journey/wallScenes/proLayers";
import type { Rgba } from "@/journey/wallScenes/layers";

// a cabinet (x 20–60, y 20–50) against a beige wall; its top (y 20–24) is a beige 20 off the wall's
const W = 80, H = 60;
const WALL: [number, number, number] = [214, 204, 190];
const fill = (f: (x: number, y: number) => [number, number, number]): Rgba => {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data.set([...f(x, y), 255], (y * W + x) * 4);
  return { data, width: W, height: H };
};
const cabinet = (x: number, y: number) => x >= 20 && x < 60 && y >= 20 && y < 50;
const photo = fill((x, y) => (cabinet(x, y) ? (y < 24 ? [196, 186, 170] : [120, 80, 50]) : WALL));
const mask = (f: (x: number, y: number) => boolean) => { const m = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (f(x, y)) m[y * W + x] = 1; return m; };
const blob = mask((x, y) => x >= 18 && x < 62 && y >= 18 && y < 52);
const wall = mask((x, y) => y < 50);
const surface = new Float32Array(W * H);
const anyPiece = new Uint8Array(blob.map((v) => (v >= 0.5 ? 1 : 0)));
const area = { x0: 4, y0: 4, x1: 76, y1: 58 };
const at = (m: Float32Array, x: number, y: number) => m[y * W + x];

describe("a piece's top in a colour close to the wall's", () => {
  it("stays with the piece when the empty room matches the photo closely", () => {
    const out = notPieceMask(photo, fill(() => WALL), blob, area, wall, { flat: true, surface, anyPiece });
    expect(at(out, 40, 22)).toBe(0); // the top
    expect(at(out, 19, 30)).toBe(1); // wall inside the outline's rim
  });
  it("is still treated as wall when the empty room only roughly matches (a separate AI picture)", () => {
    const rough = fill((x, y) => WALL.map((v, c) => v + (((x * 7 + y * 13 + c * 5) % 33) - 16)) as [number, number, number]);
    const out = notPieceMask(photo, rough, blob, area, wall, { flat: true, surface, anyPiece });
    expect(at(out, 19, 30)).toBe(1);
  });
});
