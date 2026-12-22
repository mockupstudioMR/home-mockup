import { describe, expect, it, vi } from "vitest";
import { PlacementError, checkPlacement, type Placement } from "@/journey/wallScenes/placementCheck";
import { castShadow } from "@/journey/library/compose";

vi.mock("@/lib/looseDb", () => ({ supabase: { from: () => ({}), storage: { from: () => ({}) }, auth: {} } }));

const W = 160, H = 120;
const rect = (x0: number, y0: number, x1: number, y1: number) => { const a = new Float32Array(W * H); for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) a[y * W + x] = 1; return a; };
const target = { x0: 40, y0: 40, x1: 120, y1: 100 };
function piece(a: Float32Array, more: Partial<Placement> = {}): Placement {
  return { placed: a, visible: a, shadow: castShadow(a, W, H), target, outline: rect(40, 40, 120, 100), src: { x0: 0, y0: 0, x1: 80, y1: 60 }, W, H, floorTop: 80, ...more };
}
const of = (q: Placement) => checkPlacement(q).faults.map((f) => f.check);

describe("a wall shows only pieces that sit right", () => {
  const good = rect(40, 40, 120, 100);
  it("a piece in its place passes", () => expect(of(piece(good))).toEqual([]));
  it("floating or sunk fails", () => {
    expect(of(piece(rect(40, 30, 120, 90)))).toContain("floor");
    expect(of(piece(rect(40, 48, 120, 108)))).toContain("floor");
  });
  it("standing inside the wall fails", () => expect(of(piece(good, { floorTop: 104 }))).toEqual(["wall"]));
  it("a place left half empty fails (the floor showed through the sofa behind a round table)", () => expect(of(piece(rect(40, 62, 120, 100)))).toContain("place"));
  it("a picture pulled far out of its proportions fails, a rug doesn't", () => {
    const src = { x0: 0, y0: 0, x1: 30, y1: 60 };
    expect(of(piece(good, { src }))).toEqual(["stretch"]);
    expect(of(piece(good, { src, flat: true }))).toEqual([]);
  });
  it("no contact shadow fails, unless the feet are hidden behind another piece", () => {
    const shadow = { data: new Uint8ClampedArray(W * H * 4).fill(255), width: W, height: H };
    expect(of(piece(good, { shadow }))).toEqual(["shadow"]);
    expect(of(piece(good, { shadow, visible: rect(40, 40, 120, 80) }))).toEqual([]);
  });
  it("names every piece at once", () => {
    const e = new PlacementError([{ title: "Sofa", faults: [{ check: "floor", reason: "it floats above the floor" }] }, { title: "Pouf", faults: [{ check: "stretch", reason: "it is stretched" }] }]);
    expect(e.message).toContain("Sofa: it floats above the floor; Pouf: it is stretched");
  });
});

describe("only approved pieces: no whole-room picture, no image-AI walls", () => {
  it("is switched on, and asking for the whole room makes nothing", async () => {
    const r = await import("@/journey/wallScenes/runner");
    expect(r.LIBRARY_ONLY).toBe(true);
    expect(r.WHOLE_ROOM_PICTURE).toBe(false);
    const { EMPTY } = await import("@/journey/state"), save = vi.fn();
    await r.makeRoomPictures(() => EMPTY as never, save, ["room"], "taken-apart");
    expect(save).not.toHaveBeenCalled();
  });
});
