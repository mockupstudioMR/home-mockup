import { describe, expect, it } from "vitest";
import { castShadow, opaqueBox, placePiece, recolour } from "@/journey/library/compose";
import { keyFor, keyOf, parseKey, viewOf, fromRow, toRow, LIB_CAMERA } from "@/journey/library/pieceLibrary";
import type { Rgba } from "@/journey/wallScenes/layers";

const img = (w: number, h: number, f: (x: number, y: number) => number[] | null): Rgba => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = f(x, y); if (c) data.set([...c, 255], (y * w + x) * 4); }
  return { data, width: w, height: h };
};
const px = (im: Rgba, x: number, y: number) => Array.from(im.data.slice((y * im.width + x) * 4, (y * im.width + x) * 4 + 3));
// a library armchair: light grey seat (x 10–30, y 10–30) on two dark wooden legs, transparent round it
const grey = [200, 200, 198], leg = [70, 45, 30];
const chair = img(40, 40, (x, y) => (x >= 10 && x < 30 && y >= 10 && y < 30 ? grey : y >= 30 && y < 36 && (x === 11 || x === 28) ? leg : null));

describe("the piece library", () => {
  it("keys and the side a piece shows", () => {
    expect(parseKey(keyOf({ category: "sofa", shape: "curved", view: 90 }))).toEqual({ category: "sofa", shape: "curved", view: 90 });
    expect(parseKey("nope:x:45")).toBeNull();
    expect(viewOf({ rot: 0 }, "A")).toBe(0); // against wall A, facing into the room: its front
    expect(viewOf({ rot: Math.PI }, "C")).toBe(0);
    expect(viewOf({ rot: Math.PI / 2 }, "A")).toBe(90); // turned a quarter: its side
    expect(keyFor({ category: "rug", shape: "flat", rot: 1.2 }, "B").view).toBe(0); // a rug looks the same from every side
    const row = toRow({ key: { category: "sofa", shape: "curved", view: 0 }, pieceUrl: "p.png", referenceUrl: "r.png", width: 1024, height: 1024, approved: true });
    expect(row.camera_key).toBe(LIB_CAMERA.key);
    expect(fromRow(row as never)?.key).toEqual({ category: "sofa", shape: "curved", view: 0 });
  });

  it("places a piece by its 3D box: only its size changes, edges on black", () => {
    expect(opaqueBox(chair)).toEqual({ x0: 10, y0: 10, x1: 30, y1: 36 });
    const { colour, alpha } = placePiece(chair, { x0: 100, y0: 50, x1: 140, y1: 102 }, 200, 120);
    expect(px(colour, 120, 70)).toEqual(grey);
    expect(px(colour, 50, 50)).toEqual([0, 0, 0]); // black everywhere else
    expect(alpha[70 * 200 + 120]).toBe(1);
    expect(alpha[101 * 200 + 103]).toBe(1); // the left leg reaches the bottom of the box
    expect(alpha[45 * 200 + 120]).toBe(0);
  });

  it("recolours the fabric only, keeping its light; the wooden legs keep their colour", () => {
    const { colour, alpha } = placePiece(chair, { x0: 0, y0: 0, x1: 40, y1: 52 }, 40, 52);
    const sage = recolour(colour, alpha, "#9BAA8F");
    const seat = px(sage, 20, 10);
    expect(Math.abs(seat[0] - 0x9b) + Math.abs(seat[1] - 0xaa) + Math.abs(seat[2] - 0x8f)).toBeLessThan(12);
    let legs = 0;
    for (let p = 0; p < alpha.length; p++) {
      const c = px(colour, p % 40, Math.floor(p / 40));
      if (alpha[p] && c[0] < 110 && c[0] - c[2] > 20) { legs++; expect(px(sage, p % 40, Math.floor(p / 40))).toEqual(c); } // wood keeps its colour
    }
    expect(legs).toBeGreaterThan(4);
  });

  it("draws the shadow from the outline: black on the piece, dark where it meets the floor, fading out", () => {
    const { alpha } = placePiece(chair, { x0: 60, y0: 20, x1: 100, y1: 72 }, 160, 100);
    const sh = castShadow(alpha, 160, 100);
    expect(px(sh, 80, 40)).toEqual([0, 0, 0]);
    const under = px(sh, 62, 73)[0], away = px(sh, 80, 95)[0], far = px(sh, 5, 5)[0];
    expect(under).toBeLessThan(200);
    expect(away).toBeGreaterThan(under);
    expect(far).toBe(255);
  });
});

import { sampleRoom } from "@/journey/library/reference";
import { LIB_CATEGORIES } from "@/journey/library/pieceLibrary";
import { LIBRARY } from "@/journey/showroom3d/library";

describe("the library's sample rooms", () => {
  it("every library type builds as that type, in the asked style, facing the camera or turned", () => {
    for (const c of LIB_CATEGORIES) {
      const shape = LIBRARY[c][0].id;
      const { m, id } = sampleRoom({ category: c, shape, view: 0 });
      const p = m.pieces.find((x) => x.id === id)!;
      expect([c, p.category, p.shape]).toEqual([c, c, shape]);
      expect(sampleRoom({ category: c, shape, view: 90 }).m.pieces[0].rot).toBeCloseTo(Math.PI / 2);
    }
  });
});
