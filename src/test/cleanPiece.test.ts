import { describe, expect, it } from "vitest";
import { cleanPiece, opaqueBox, placePiece } from "@/journey/library/compose";
import { composeWall } from "@/journey/wallScenes/composition";
import type { Rgba } from "@/journey/wallScenes/layers";

const W = 100, H = 100;
const blank = (): Rgba => ({ data: new Uint8ClampedArray(W * H * 4), width: W, height: H });
const fill = (img: Rgba, x0: number, y0: number, x1: number, y1: number, rgba: number[]) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) img.data.set(rgba, (y * W + x) * 4); };
const alphaAt = (img: Rgba, x: number, y: number) => img.data[(y * W + x) * 4 + 3];
// the sketch has the piece at x 30–70, y 20–80 (0–1 of the picture)
const expectBox = { x0: 0.3, y0: 0.2, x1: 0.7, y1: 0.8 };

describe("cleanPiece: a library picture made safe before it is placed", () => {
  it("drops a floor patch and a shadow pool the AI left under the piece", () => {
    const img = blank();
    fill(img, 30, 20, 70, 80, [210, 208, 204, 255]); // the piece
    fill(img, 15, 80, 85, 95, [150, 110, 80, 255]); // a patch of floor joined to its feet
    fill(img, 10, 95, 90, 100, [40, 40, 40, 90]); // a soft shadow pool
    const c = cleanPiece(img, expectBox)!;
    // only a small drift margin round the sketch's box is left (4 px at the sides, 2 below)
    expect(opaqueBox(c)).toEqual({ x0: 26, y0: 20, x1: 74, y1: 82 });
    expect(alphaAt(c, 50, 90)).toBe(0);
    expect(alphaAt(c, 50, 97)).toBe(0);
    expect(alphaAt(c, 50, 50)).toBe(255);
  });

  it("takes away a backdrop when the picture came back without transparency (no black rectangle)", () => {
    const img = blank();
    fill(img, 0, 0, W, H, [8, 8, 10, 255]); // black backdrop
    fill(img, 30, 20, 70, 80, [200, 196, 190, 255]);
    const c = cleanPiece(img)!;
    expect(opaqueBox(c)).toEqual({ x0: 30, y0: 20, x1: 70, y1: 80 });
  });

  it("keeps soft anti-aliased edge pixels, drops loose specks and a second object", () => {
    const img = blank();
    fill(img, 30, 20, 70, 80, [200, 196, 190, 255]);
    fill(img, 70, 20, 71, 80, [200, 196, 190, 120]); // its soft edge
    fill(img, 5, 5, 7, 7, [90, 90, 90, 255]); // a speck far off
    const c = cleanPiece(img)!;
    expect(alphaAt(c, 70, 50)).toBe(120);
    expect(alphaAt(c, 6, 6)).toBe(0);
  });

  it("keeps a piece the AI drew well off its sketch whole, rather than cutting it", () => {
    const img = blank();
    fill(img, 5, 10, 45, 70, [200, 196, 190, 255]); // drawn far left of where the sketch has it
    expect(opaqueBox(cleanPiece(img, expectBox)!)).toEqual({ x0: 5, y0: 10, x1: 45, y1: 70 });
  });

  it("leaves a clean piece exactly as it is", () => {
    const img = blank();
    fill(img, 30, 20, 70, 80, [200, 196, 190, 255]);
    expect(Array.from(cleanPiece(img, expectBox)!.data)).toEqual(Array.from(img.data));
  });

  it("gives null when nothing of the piece is left", () => {
    expect(cleanPiece(blank())).toBeNull();
  });
});

describe("placePiece: the shape fit stays near the even stretch", () => {
  it("doesn't squash a piece into a sliver when its shape and the room's disagree", () => {
    const piece = blank();
    fill(piece, 0, 0, 100, 10, [200, 200, 200, 255]); // a thin top
    fill(piece, 0, 10, 5, 100, [200, 200, 200, 255]); fill(piece, 95, 10, 100, 100, [200, 200, 200, 255]); // legs
    const shape = new Uint8Array(W * H);
    for (let y = 10; y < 90; y++) for (let x = 10; x < 90; x++) shape[y * W + x] = 1; // the room has a solid block
    const { alpha } = placePiece(piece, { x0: 10, y0: 10, x1: 90, y1: 90 }, W, H, false, shape);
    // the top may grow, but by no more than 12% of the box (≈ 10 px) beyond its even-stretch rows (8)
    let rows = 0;
    for (let y = 10; y < 90; y++) if (alpha[y * W + 50]) rows++;
    expect(rows).toBeLessThanOrEqual(8 + 11);
  });
});

describe("composeWall: drawing order", () => {
  it("draws a rug before a sideboard in the same band, even when the rug's front edge is lower", () => {
    const m = { pieces: [{ id: "rug", category: "rug", name: "Rug" }, { id: "sb", category: "console", name: "Sideboard" }], extras: [] } as never;
    const canvas = { width: 1000, height: 600, pxPerCm: 2, wallX: 0, wallY: 0, lengthCm: 500, heightCm: 300, preset: "x" } as never;
    const specs = [
      { specId: "r", name: "rug", kind: "rug", isDefault: true, mount: "floor", bottomCm: 0, depthBand: 1, layerGroup: "floor", cutPadding: 0.2, shadowMarginCm: 0, hotspot: [0.5, 0.5], minPx: 0, inWallPictures: true },
      { specId: "s", name: "sideboard", kind: "storage", isDefault: true, mount: "floor", bottomCm: 0, depthBand: 1, layerGroup: "furniture", cutPadding: 0.2, shadowMarginCm: 8, hotspot: [0.5, 0.5], minPx: 0, inWallPictures: true },
    ] as never;
    const c = composeWall(m, "A", { rug: [10, 70, 60, 25], sb: [20, 40, 40, 35] }, canvas, specs);
    const z = Object.fromEntries(c.items.map((it) => [it.key, it.zOrder]));
    expect(z.rug).toBeLessThan(z.sb);
  });
});
