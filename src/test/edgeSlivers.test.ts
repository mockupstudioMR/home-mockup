import { describe, expect, it } from "vitest";
import { mendNotches, placePiece } from "@/journey/library/compose";
import type { Rgba } from "@/journey/wallScenes/layers";

/**
 * An AI-made piece's rough edge leaves bumps and slivers of the piece just outside its 3D outline, and stretched to
 * its place its rim was mixed with the transparent background's colour (black): on the wall a ragged, dark-specked
 * outline that carried the old room (layer benchmark, 15 Dec 2026). Now the bumps within 2 px of the outline are
 * dropped (what a 5×5 opening takes away) and the rim's colour is un-premultiplied.
 */
const W = 40, H = 30;
const layer = () => ({ colour: { data: new Uint8ClampedArray(W * H * 4), width: W, height: H } as Rgba, alpha: new Float32Array(W * H) });
const box = (x0: number, y0: number, x1: number, y1: number) => {
  const m = new Uint8Array(W * H);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) m[y * W + x] = 1;
  return m;
};

describe("a piece's edge outside its 3D outline", () => {
  it("bumps and specks just outside the outline are dropped", () => {
    const own = box(10, 5, 30, 25), l = layer();
    for (let p = 0; p < W * H; p++) if (own[p]) l.alpha[p] = 1;
    for (const x of [12, 13, 20]) l.alpha[4 * W + x] = 1; // bumps on the top edge (two and one long)
    for (let y = 10; y < 14; y++) l.alpha[y * W + 30] = 1; // a bump four long on the right edge
    l.alpha[15 * W + 31] = 1; // a speck 2 px out
    const m = mendNotches(l, own, W, H);
    for (const [x, y] of [[12, 4], [13, 4], [20, 4], [30, 11], [31, 15]]) expect(m.alpha[y * W + x]).toBe(0);
    for (let p = 0; p < W * H; p++) if (own[p]) expect(m.alpha[p]).toBe(1); // the piece itself untouched
  });

  it("a piece really bigger than its outline, and anything farther out, keeps its pixels", () => {
    const own = box(10, 5, 30, 25), l = layer();
    for (let y = 5; y < 25; y++) for (let x = 10; x < 33; x++) l.alpha[y * W + x] = 1; // 3 px wider than its outline all down one side
    l.alpha[15 * W + 36] = 1; // a part 6 px out (a product's own detail)
    const m = mendNotches(l, own, W, H);
    for (let y = 7; y < 23; y++) for (const x of [30, 31, 32]) expect(m.alpha[y * W + x]).toBe(1);
    expect(m.alpha[15 * W + 36]).toBe(1);
  });

  it("the rim's colour is not darkened by the transparent background", () => {
    const pw = 20, ph = 20, piece: Rgba = { data: new Uint8ClampedArray(pw * ph * 4), width: pw, height: ph };
    for (let y = 5; y < 15; y++) for (let x = 5; x < 15; x++) piece.data.set([200, 160, 120, 255], (y * pw + x) * 4);
    // stretched 2.5× so edge pixels fall between the piece and its (black, transparent) background
    const { colour, alpha } = placePiece(piece, { x0: 0, y0: 0, x1: 25, y1: 25 }, 25, 25, false, undefined, false);
    for (let p = 0; p < 25 * 25; p++) if (alpha[p]) expect(colour.data[p * 4]).toBe(200);
  });

  it("a thin leg placed a pixel off its outline gets the outline's edge column back", () => {
    // the leg's 3D outline is columns 10–12; the placed leg came out at 11–13 (a pixel to the right)
    const own = box(10, 5, 13, 25), l = layer();
    for (let y = 5; y < 25; y++) for (let x = 11; x < 14; x++) { l.alpha[y * W + x] = 1; l.colour.data.set([90, 60, 40, 255], (y * W + x) * 4); }
    const m = mendNotches(l, own, W, H);
    for (let y = 6; y < 24; y++) expect(m.alpha[y * W + 10]).toBe(1);
    expect(Array.from(m.colour.data.slice((15 * W + 10) * 4, (15 * W + 10) * 4 + 3))).toEqual([90, 60, 40]);
    // and never grows past the outline
    for (let y = 5; y < 25; y++) expect(m.alpha[y * W + 9]).toBe(0);
  });
});
