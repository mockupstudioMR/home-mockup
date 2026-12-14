import { describe, expect, it } from "vitest";
import { RECOLOURED, combineShade, photoFinish, recolour, relit, withRoomShadow } from "@/journey/library/compose";
import { libraryChoices } from "@/journey/library/choose";
import type { Rgba } from "@/journey/wallScenes/layers";
import type { WallItem } from "@/journey/wallScenes/items";

const W = 40, H = 20;
const img = (f: (x: number, y: number) => number[]): Rgba => { const d = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) d.set([...f(x, y), 255], (y * W + x) * 4); return { data: d, width: W, height: H }; };
const all = new Float32Array(W * H).fill(1);

describe("realism without AI", () => {
  it("a recoloured fabric keeps its light and weave (not one flat colour), more than before", () => {
    // light grey fabric: lit on the left, a fine weave
    const fabric = img((x, y) => { const v = 190 + (20 - x) * 1.2 + ((x + y) % 2 ? 6 : -6); return [v, v, v - 3]; });
    const out = recolour(fabric, all, "#8B4513");
    const at = (x: number, y: number) => out.data[(y * W + x) * 4];
    expect(at(2, 10)).toBeGreaterThan(at(37, 10) + 20); // its light: left brighter
    expect(Math.abs(at(10, 10) - at(11, 10))).toBeGreaterThan(3); // its weave
    expect(out.data[(10 * W + 10) * 4]).toBeGreaterThan(out.data[(10 * W + 10) * 4 + 2]); // the new colour: brown
  });
  it("only upholstery and rugs take the person's colours, and only they get colour options", () => {
    expect(RECOLOURED.has("sofa")).toBe(true); expect(RECOLOURED.has("table")).toBe(false); expect(RECOLOURED.has("console")).toBe(false);
    const a = (category: string, shape: string) => [`${category}:${shape}:0`, { key: { category, shape, view: 0 }, pieceUrl: "p", referenceUrl: "r", width: 1024, height: 1024, approved: true }] as const;
    const lib = new Map([a("table", "round"), a("table", "oval"), a("sofa", "straight")]) as never;
    const items = [{ id: "t", title: "Coffee table", group: "furniture", current: "", mainName: "", alts: [] }, { id: "s", title: "Sofa", group: "furniture", current: "", mainName: "", alts: [] }] as WallItem[];
    const m = { pieces: [{ id: "t", category: "table", shape: "round", rot: 0, color: "#888888" }, { id: "s", category: "sofa", shape: "straight", rot: 0, color: "#888888" }], extras: [], palette: [{ name: "Rust", hex: "#B4503C" }, { name: "Plum", hex: "#4A1C4C" }] } as never;
    const r = libraryChoices(items, m, "A", lib);
    expect(r.choice.get("t")!.every((o) => o.colour === "#888888")).toBe(true); // another style, never another colour
    expect(r.choice.get("s")!.some((o) => o.colour !== "#888888")).toBe(true);
  });
  it("a piece is lit as a whole, its shadow takes the room's real shadow, and the photo finish is the same wherever it is applied", () => {
    const c = img(() => [100, 100, 100]);
    expect(relit(c, all, 1.1).data[0]).toBe(110);
    const sh = img(() => [200, 200, 200]), cast = new Uint8Array(W * H).fill(128);
    // the darker of the two, a third of the other on top (combineShade), never multiplied to near black
    expect(withRoomShadow(sh, cast).data[0]).toBe(combineShade(200, 128));
    expect(withRoomShadow(sh, cast).data[0]).toBeGreaterThan(100);
    const a = photoFinish(img((x) => [x * 6, 120, 200])), b = photoFinish(img((x) => [x * 6, 120, 200]));
    expect(Array.from(a.data)).toEqual(Array.from(b.data)); // pointwise and repeatable: background and layers match
    const mid = photoFinish(img(() => [128, 128, 128])), cx = (10 * W + 20) * 4, corner = 0;
    expect(mid.data[cx]).toBeGreaterThan(mid.data[corner]); // a soft vignette
    expect(mid.data[cx]).toBeGreaterThan(mid.data[cx + 2]); // a touch warmer
  });
});
