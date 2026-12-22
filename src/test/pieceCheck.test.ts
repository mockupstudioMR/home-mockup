import { describe, expect, it } from "vitest";
import { checkPiece } from "@/journey/library/pieceCheck";
import type { Rgba } from "@/journey/wallScenes/layers";

const S = 200;
/** A simple chair: a back and seat on two legs (the right one ending `cut` px early), moved by dx. */
function chair({ dx = 0, cut = 0, w = 80 } = {}): Uint8Array {
  const m = new Uint8Array(S * S);
  const rect = (x0: number, y0: number, x1: number, y1: number) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) m[y * S + x + dx] = 1; };
  rect(60, 40, 60 + w, 130); rect(62, 130, 70, 170); rect(50 + w, 130, 58 + w, 170 - cut);
  return m;
}
const picture = (m: Uint8Array): Rgba => { const d = new Uint8ClampedArray(S * S * 4); for (let p = 0; p < m.length; p++) if (m[p]) d.set([200, 198, 190, 255], p * 4); return { data: d, width: S, height: S }; };
const sketch = { mask: chair(), width: S, height: S };
const faults = (img: Rgba) => checkPiece(img, sketch, "chair").faults.map((f) => f.check);

describe("a piece may be approved only when it passes every check", () => {
  it("a piece on its sketch passes, one pixel off too", () => {
    expect(checkPiece(picture(chair()), sketch, "chair")).toMatchObject({ ok: true, faults: [] });
    expect(faults(picture(chair({ dx: 1 })))).toEqual([]);
  });
  it("a cut leg fails, however small a part of the piece it is", () => expect(faults(picture(chair({ cut: 14 })))).toEqual(["legs"]));
  it("another angle or size fails: its outline isn't the sketch's", () => {
    expect(faults(picture(chair({ w: 55 })))).toContain("shape");
    expect(faults(picture(chair({ dx: 25 })))).toContain("shape");
  });
  it("floor left round the feet fails", () => {
    const img = picture(chair());
    for (let y = 166; y < 184; y++) for (let x = 40; x < 160; x++) if (!img.data[(y * S + x) * 4 + 3]) img.data.set([198, 196, 190, 255], (y * S + x) * 4);
    expect(faults(img)).toContain("leftovers");
  });
  it("a soft shadow pool the walls clean away doesn't fail it", () => {
    const img = picture(chair());
    for (let y = 168; y < 176; y++) for (let x = 45; x < 150; x++) if (!img.data[(y * S + x) * 4 + 3]) img.data.set([30, 30, 30, 90], (y * S + x) * 4);
    expect(faults(img)).toEqual([]);
  });
  it("an empty picture and one cut by its frame fail", () => {
    expect(faults(picture(new Uint8Array(S * S)))).toEqual(["empty"]);
    expect(faults(picture(chair({ dx: 60 })))).toContain("frame");
  });
  it("without a sketch (a shop piece) says what it couldn't check", () => {
    expect(checkPiece(picture(chair({ cut: 14 })), null)).toMatchObject({ ok: true, notChecked: ["shape", "legs", "leftovers"] });
  });
});
