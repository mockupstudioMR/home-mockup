import { describe, expect, it } from "vitest";
import { drawPro, proPiece, surfaceLayer } from "@/journey/wallScenes/proLayers";
import { wallMask as findWall } from "@/journey/wallScenes/wallPaint";
import type { Rgba } from "@/journey/wallScenes/layers";

const W = 80, H = 60;
const fill = (f: (x: number, y: number) => [number, number, number]): Rgba => {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const [r, g, b] = f(x, y); const i = (y * W + x) * 4; data.set([r, g, b, 255], i); }
  return { data, width: W, height: H };
};
const inSofa = (x: number, y: number) => x >= 10 && x < 40 && y >= 20 && y < 40;
const inTable = (x: number, y: number) => x >= 50 && x < 66 && y >= 36 && y < 44;
const terracotta: [number, number, number] = [196, 110, 80], mustard: [number, number, number] = [214, 170, 60], oak: [number, number, number] = [170, 140, 110];
const room = (wall: [number, number, number]) => (x: number, y: number): [number, number, number] => (y < 40 ? wall : oak);
// the photo: a green sofa and a table with a soft shadow on the floor under it
const plate = fill(room(terracotta));
const photo = fill((x, y) => {
  if (inSofa(x, y)) return [70, 110, 80];
  if (inTable(x, y)) return [90, 60, 40];
  const base = room(terracotta)(x, y);
  return y >= 44 && y < 48 && x >= 50 && x < 66 ? (base.map((v) => Math.round(v * 0.6)) as [number, number, number]) : base;
});
const box = (x0: number, y0: number, x1: number, y1: number) => ({ x0, y0, x1, y1 });
const px = (img: Rgba, x: number, y: number) => Array.from(img.data.slice((y * W + x) * 4, (y * W + x) * 4 + 3));

describe("PRO layers", () => {
  // the outlines, as segmentation of the photo gives them (here: exact)
  const maskOf = (f: (x: number, y: number) => boolean) => { const m = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (f(x, y)) m[y * W + x] = 1; return m; };
  const sofaMask = maskOf(inSofa), tableMask = maskOf(inTable), wallMask = maskOf((x, y) => y < 40 && !inSofa(x, y));

  it("a sofa over a new wall colour shows no trace of the old wall around it", () => {
    const sofa = proPiece(photo, plate, sofaMask, box(14, 24, 36, 36), box(4, 14, 46, 46));
    expect(sofa.cover).toBeGreaterThan(0.8);
    const newRoom = fill(room(mustard));
    const out = drawPro(newRoom, sofa);
    expect(px(out, 25, 30)).toEqual([70, 110, 80]); // the sofa itself
    // no dark rim on its edge: the edge pixel lies between the sofa and the new wall
    const [er, eg] = px(out, 10, 30);
    expect(er).toBeGreaterThanOrEqual(70); expect(eg).toBeGreaterThanOrEqual(110);
    // right next to the sofa, the new wall: nothing terracotta
    for (const [x, y] of [[9, 30], [40, 30], [25, 19], [8, 22]]) {
      const [r, g, b] = px(out, x, y);
      expect(Math.abs(r - mustard[0]) + Math.abs(g - mustard[1]) + Math.abs(b - mustard[2])).toBeLessThan(20);
    }
  });

  it("a table keeps its contact shadow on the floor, so it doesn't float", () => {
    const table = proPiece(photo, plate, tableMask, box(52, 37, 64, 43), box(44, 30, 72, 54));
    const out = drawPro(fill(room(mustard)), table);
    const [r] = px(out, 58, 46);
    expect(r).toBeLessThan(oak[0] * 0.75); // darker than the bare floor: the shadow is there
    expect(px(out, 58, 52)[0]).toBeGreaterThan(oak[0] - 6); // and it fades out further away
  });

  it("a neighbouring piece and a slightly darker empty room never become the piece's shadow", () => {
    // a dark cabinet right beside the sofa, and an empty room 8% brighter than the photo overall
    const inCab = (x: number, y: number) => x >= 42 && x < 48 && y >= 22 && y < 40;
    const shot = fill((x, y) => (inSofa(x, y) ? [70, 110, 80] : inCab(x, y) ? [40, 30, 25] : room(terracotta)(x, y)));
    const bright = fill((x, y) => room(terracotta)(x, y).map((v) => Math.min(255, Math.round(v * 1.08))) as [number, number, number]);
    const sofa = proPiece(shot, bright, sofaMask, box(14, 24, 36, 36), box(4, 14, 52, 46), maskOf(inCab));
    for (const [x, y] of [[44, 30], [46, 25], [6, 16], [30, 16]]) expect([x, y, sofa.shadow.data[(y * W + x) * 4]]).toEqual([x, y, 255]);
    expect(sofa.shadow.data[(30 * W + 25) * 4]).toBe(0); // black under the sofa itself (multiply, then lighten)
  });

  it("cuts a wall layer to the wall alone", () => {
    const l = surfaceLayer(fill(room(mustard)), wallMask, 0);
    expect(l.data[(10 * W + 5) * 4 + 3]).toBe(255);
    expect(l.data[(50 * W + 5) * 4 + 3]).toBe(0);
  });

  it("a coarse outline (a segmentation blob) brings none of the old wall with the sofa", () => {
    // the blob reaches 6 px past the sofa on every side, as Gemini's masks do
    const blob = maskOf((x, y) => x >= 4 && x < 46 && y >= 14 && y < 46);
    const wall = findWall(photo, box(2, 2, 70, 10));
    const sofa = proPiece(photo, plate, blob, box(14, 24, 36, 36), box(0, 8, 52, 52), undefined, wall);
    const out = drawPro(fill(room(mustard)), sofa);
    for (const [x, y] of [[6, 25], [42, 25], [25, 16], [7, 16]]) {
      const [r, g, b] = px(out, x, y);
      expect(Math.abs(r - mustard[0]) + Math.abs(g - mustard[1]) + Math.abs(b - mustard[2])).toBeLessThan(20);
    }
    expect(px(out, 25, 30)).toEqual([70, 110, 80]);
  });

  it("thin legs and rockers survive, while a mixed edge pixel is still dropped", () => {
    // a seat (x 20–50, y 14–30) on two legs 2 px wide (x 24–25 and 44–45, y 30–48) in front of the terracotta wall;
    // the seat's right edge pixel (x 50) is half seat, half wall, as a photo's edge pixel is
    const seat: [number, number, number] = [60, 60, 66], leg: [number, number, number] = [30, 30, 32];
    const inSeat = (x: number, y: number) => x >= 20 && x < 50 && y >= 14 && y < 30;
    const inLeg = (x: number, y: number) => y >= 30 && y < 48 && (x === 24 || x === 25 || x === 44 || x === 45);
    const shot = fill((x, y) => (inSeat(x, y) ? seat : inLeg(x, y) ? leg : x === 50 && y >= 14 && y < 30 ? [128, 85, 73] : room(terracotta)(x, y)));
    const outline = maskOf((x, y) => (x >= 20 && x <= 50 && y >= 14 && y < 30) || inLeg(x, y));
    const chair = proPiece(shot, plate, outline, box(22, 16, 48, 46), box(10, 6, 60, 54));
    const on = drawPro(fill(room(mustard)), chair);
    expect(px(on, 24, 40)).toEqual(leg); // both legs are drawn whole, not trimmed away
    expect(px(on, 45, 40)).toEqual(leg);
    expect(px(on, 35, 20)).toEqual(seat);
    const [r, g] = px(on, 50, 20); // the mixed edge pixel: the new wall, not the old blend
    expect(Math.abs(r - mustard[0]) + Math.abs(g - mustard[1])).toBeLessThan(20);
  });

  it("the floor in a piece's contact shadow inside its outline stays out, a grey piece on a pale room keeps its edge", () => {
    // a box (x 30–50, y 44–54) on the oak floor, the floor round it darkened to 60% (its contact shadow); the
    // outline runs 2 px past it, over that shadow: the shadowed floor is left out, the new floor shows there
    const inBox = (x: number, y: number) => x >= 30 && x < 50 && y >= 44 && y < 54;
    const near = (x: number, y: number) => x >= 26 && x < 54 && y >= 41 && y < 58;
    const boxCol: [number, number, number] = [190, 100, 120], walnut: [number, number, number] = [92, 64, 46];
    const shot = fill((x, y) => (inBox(x, y) ? boxCol : near(x, y) ? (oak.map((v) => Math.round(v * 0.6)) as [number, number, number]) : room(terracotta)(x, y)));
    const outline = maskOf((x, y) => x >= 28 && x < 52 && y >= 42 && y < 56);
    const piece = proPiece(shot, plate, outline, box(32, 46, 48, 52), box(20, 34, 60, 60));
    for (const [x, y] of [[28, 48], [29, 48], [51, 50], [40, 42], [40, 55]]) expect([x, y, piece.alpha[y * W + x]]).toEqual([x, y, 0]);
    for (const [x, y] of [[30, 44], [49, 53], [40, 49]]) expect([x, y, piece.alpha[y * W + x]]).toEqual([x, y, 1]);
    // a grey box on the oak floor is a darker oak-ish grey all over: nothing of it goes as "shadow"
    const grey: [number, number, number] = [102, 84, 66]; // oak at 60%: the box looks like shaded floor itself
    const shot2 = fill((x, y) => (inBox(x, y) ? grey : room(terracotta)(x, y)));
    const greyPiece = proPiece(shot2, plate, maskOf(inBox), box(32, 46, 48, 52), box(20, 34, 60, 60));
    for (const [x, y] of [[30, 44], [49, 53], [30, 50], [40, 44]]) expect([x, y, greyPiece.alpha[y * W + x]]).toEqual([x, y, 1]);
  });

  it("a table's outline that reaches over the chair beside it leaves the chair's pixels to the chair", () => {
    // a pink table (top x 20–50, y 30–36; legs x 20–22 and 48–50 down to y 52) and a blue chair right of it
    // (x 53–62, y 36–52); the table's outline (a blob) runs 4 px past it and over the chair's left side, as does
    // the chair's over the table's leg
    const pink: [number, number, number] = [190, 100, 120], blue: [number, number, number] = [70, 105, 125];
    const inTop = (x: number, y: number) => x >= 20 && x < 50 && y >= 30 && y < 36;
    const inTbl = (x: number, y: number) => inTop(x, y) || (y >= 36 && y < 52 && ((x >= 20 && x < 22) || (x >= 48 && x < 50)));
    const inChair = (x: number, y: number) => x >= 53 && x < 62 && y >= 36 && y < 52;
    const shot = fill((x, y) => (inTbl(x, y) ? pink : inChair(x, y) ? blue : room(terracotta)(x, y)));
    const tableBlob = maskOf((x, y) => (x >= 16 && x < 58 && y >= 26 && y < 40) || (y >= 36 && y < 54 && ((x >= 17 && x < 25) || (x >= 45 && x < 58))));
    const chairBlob = maskOf((x, y) => x >= 46 && x < 64 && y >= 34 && y < 54);
    const table = proPiece(shot, plate, tableBlob, box(22, 31, 48, 50), box(6, 18, 72, 58), chairBlob);
    for (const [x, y] of [[53, 40], [55, 45], [56, 38]]) expect([x, y, table.alpha[y * W + x]]).toEqual([x, y, 0]); // the chair
    for (const [x, y] of [[48, 45], [49, 40], [30, 33]]) expect([x, y, table.alpha[y * W + x]]).toEqual([x, y, 1]); // the table, overlap or not
    // a chair in the table's own colours: nothing to tell them apart by, so the table keeps its outline there
    const same = fill((x, y) => (inTbl(x, y) || inChair(x, y) ? pink : room(terracotta)(x, y)));
    const t2 = proPiece(same, plate, tableBlob, box(22, 31, 48, 50), box(6, 18, 72, 58), chairBlob);
    expect(t2.alpha[40 * W + 53]).toBe(1);
  });

  it("two chairs alike, one behind the other: the rims where their outlines overlap are split between them", () => {
    // the same blue chairs: the far one x 30–44, the near one x 42–58 in front of it (both y 30–52); the far
    // chair's outline runs 2 px past what shows of it (to x 46), the near one's 2 px past it (from x 40)
    const blue: [number, number, number] = [70, 105, 125];
    const inNear = (x: number, y: number) => x >= 42 && x < 58 && y >= 30 && y < 52;
    const inFar = (x: number, y: number) => x >= 30 && x < 42 && y >= 30 && y < 52;
    const shot = fill((x, y) => (inNear(x, y) || inFar(x, y) ? blue : room(terracotta)(x, y)));
    const nearBlob = maskOf((x, y) => x >= 40 && x < 60 && y >= 28 && y < 54), farBlob = maskOf((x, y) => x >= 28 && x < 44 && y >= 28 && y < 54);
    const near = proPiece(shot, plate, nearBlob, box(43, 31, 57, 51), box(20, 18, 70, 58), farBlob);
    const far = proPiece(shot, plate, farBlob, box(31, 31, 41, 51), box(14, 18, 64, 58), nearBlob);
    for (const x of [40, 41]) expect([x, near.alpha[40 * W + x], far.alpha[40 * W + x]]).toEqual([x, 0, 1]); // the far chair
    for (const x of [42, 43]) expect([x, near.alpha[40 * W + x], far.alpha[40 * W + x]]).toEqual([x, 1, 0]); // the near chair
    expect(near.alpha[40 * W + 50]).toBe(1);
    expect(far.alpha[40 * W + 35]).toBe(1);
  });

  it("a leg in front of a piece in the same colours stays with its own piece", () => {
    // a blue chair's leg (x 40–42, y 30–56) in front of a blue sideboard (x 20–60, y 20–44), deep inside its outline
    const blue: [number, number, number] = [70, 105, 125];
    const inLeg = (x: number, y: number) => x >= 40 && x < 42 && y >= 30 && y < 56;
    const shot = fill((x, y) => (inLeg(x, y) || (x >= 20 && x < 60 && y >= 20 && y < 44) ? blue : room(terracotta)(x, y)));
    const legBlob = maskOf((x, y) => x >= 38 && x < 44 && y >= 28 && y < 58), boardBlob = maskOf((x, y) => x >= 18 && x < 62 && y >= 18 && y < 46);
    const leg = proPiece(shot, plate, legBlob, box(39, 30, 43, 56), box(30, 22, 52, 59), boardBlob);
    for (const y of [32, 38, 50]) expect([y, leg.alpha[y * W + 40], leg.alpha[y * W + 41]]).toEqual([y, 1, 1]);
  });

  it("an outline two pixels past the piece brings no ring of the old floor with it", () => {
    // a low box (x 30–50, y 44–54) on the oak floor; its outline runs 2 px past it on every side, as segmentation
    // and the gap closing do: both rings of floor are left out, so the new floor shows right up to the box
    const inBox = (x: number, y: number) => x >= 30 && x < 50 && y >= 44 && y < 54;
    const boxCol: [number, number, number] = [60, 90, 120], walnut: [number, number, number] = [92, 64, 46];
    const shot = fill((x, y) => (inBox(x, y) ? boxCol : room(terracotta)(x, y)));
    const outline = maskOf((x, y) => x >= 28 && x < 52 && y >= 42 && y < 56);
    const piece = proPiece(shot, plate, outline, box(32, 46, 48, 52), box(20, 34, 60, 60));
    const out = drawPro(fill((x, y) => (y < 40 ? mustard : walnut)), piece);
    for (const [x, y] of [[28, 48], [29, 48], [51, 50], [40, 42], [40, 43], [40, 55]]) expect([x, y, ...px(out, x, y)]).toEqual([x, y, ...walnut]);
    for (const [x, y] of [[30, 44], [49, 53], [40, 49]]) expect([x, y, ...px(out, x, y)]).toEqual([x, y, ...boxCol]);
  });
});
