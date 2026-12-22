import { describe, expect, it } from "vitest";
import { buildModel, seenOn } from "@/journey/showroom3d/model";
import { LIB_BUCKET, keyOf, keysForWall, libraryStamp, type LibAsset } from "@/journey/library/pieceLibrary";
import { libraryChanged, wallKey, wallsToMake, type WallScene } from "@/journey/wallScenes/runner";
import { GLASS_THROUGH, keepOffOthers, seeThroughGlass } from "@/journey/library/compose";
import { pieceScale } from "@/journey/wallScenes/layerAlgorithm";
import { MATERIAL_KINDS } from "@/journey/library/materials";
import type { Rgba } from "@/journey/wallScenes/layers";
import { CASES } from "../../quality/cases";

/**
 * Monica's wall (22 Dec 2026): pieces looked right in Admin › Piece library but wrong on the wall. A wall picture is
 * made once and kept; it showed "ready" although a piece it uses had been remade and approved since, and every layer
 * fix since 2 Dec reached no wall already made. And a glass coffee table carried the library studio's floor in its glass.
 */
const state = CASES.find((c) => c.name === "living")!.state;
const m = buildModel(state);
const seen = (p: Parameters<typeof seenOn>[0]) => seenOn(p, "A");
const libOf = (suffix: string): Map<string, LibAsset> => {
  const out = new Map<string, LibAsset>();
  for (const k of keysForWall(m, "A", seen).values()) out.set(keyOf(k), { key: k, pieceUrl: `https://x/storage/v1/object/public/${LIB_BUCKET}/${keyOf(k)}-${suffix}.png`, referenceUrl: "r", width: 1024, height: 1024, approved: true });
  return out;
};

describe("a wall made from library pieces knows when they change", () => {
  it("the wall has library pieces to check", () => {
    expect(keysForWall(m, "A", seen).size).toBeGreaterThan(0);
  });
  it("the same library gives the same fingerprint; a piece remade (saved under a new name) or unapproved changes it", () => {
    const lib = libOf("a"), stamp = libraryStamp(m, "A", seen, lib);
    expect(libraryStamp(m, "A", seen, libOf("a"))).toBe(stamp);
    const remade = libOf("a"), first = [...remade.keys()][0];
    remade.set(first, { ...remade.get(first)!, pieceUrl: remade.get(first)!.pieceUrl.replace("-a.png", "-b.png") });
    expect(libraryStamp(m, "A", seen, remade)).not.toBe(stamp);
    const gone = libOf("a"); gone.delete(first);
    expect(libraryStamp(m, "A", seen, gone)).not.toBe(stamp);
  });
  it("a signed address of the same picture is the same picture", () => {
    const lib = libOf("a"), signed = new Map([...lib].map(([k, a]) => [k, { ...a, pieceUrl: a.pieceUrl.replace("/object/public/", "/object/sign/") + "?token=abc" }]));
    expect(libraryStamp(m, "A", seen, signed)).toBe(libraryStamp(m, "A", seen, lib));
  });
  it("a library wall whose pieces changed is outdated and offered to make again; one made before the fingerprint isn't", () => {
    const lib = libOf("a");
    const scene = (extra: Partial<WallScene>): WallScene => ({ status: "ready", key: wallKey(state, m, "A"), at: "", library: true, ...extra });
    expect(libraryChanged(scene({ libraryStamp: libraryStamp(m, "A", seen, lib) }), m, "A", lib)).toBe(false);
    expect(libraryChanged(scene({ libraryStamp: libraryStamp(m, "A", seen, lib) }), m, "A", libOf("b"))).toBe(true);
    expect(libraryChanged(scene({}), m, "A", libOf("b"))).toBe(false);
    expect(libraryChanged(scene({ libraryStamp: "old" }), m, "A", undefined)).toBe(false);
    const walls = { A: scene({ libraryStamp: libraryStamp(m, "A", seen, lib) }) } as Record<string, WallScene>;
    for (const w of ["B", "C", "D"] as const) walls[w] = { status: "ready", key: wallKey(state, m, w), at: "" };
    const st = { ...state, showroom: { edits: {}, scenes: walls } } as typeof state;
    expect(wallsToMake(st, lib)).toEqual([]);
    expect(wallsToMake(st, libOf("b"))).toEqual(["A"]);
  });
});

const W = 40, H = 30;
const layerOf = (fill: (x: number, y: number) => [number, number, number] | null) => {
  const colour: Rgba = { data: new Uint8ClampedArray(W * H * 4), width: W, height: H }, shadow: Rgba = { data: new Uint8ClampedArray(W * H * 4).fill(255), width: W, height: H };
  const alpha = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = fill(x, y), p = y * W + x;
    colour.data[p * 4 + 3] = 255;
    if (!c) continue;
    alpha[p] = 1; colour.data.set(c, p * 4); shadow.data.set([0, 0, 0], p * 4);
  }
  return { colour, alpha, shadow };
};
// a table top 10–30 × 5–15 (glass inside), a floor-oak colour painted in its glass (the AI's studio), one highlight
const top = (x: number, y: number) => x >= 10 && x < 30 && y >= 5 && y < 15;
const isGlass = (x: number, y: number) => x >= 11 && x < 29 && y >= 6 && y < 14;

describe("glass is see-through on a wall", () => {
  const table = layerOf((x, y) => (top(x, y) ? (x === 20 && y === 10 ? [250, 250, 250] : isGlass(x, y) ? [150, 110, 70] : [40, 40, 40]) : null));
  const glass = Uint8Array.from({ length: W * H }, (_, p) => (isGlass(p % W, Math.floor(p / W)) ? 1 : 0));
  const seen = seeThroughGlass(table, glass);
  it("the room behind shows through, a little darker; the studio floor painted in the glass doesn't travel", () => {
    const p = 8 * W + 15, i = p * 4;
    expect(seen.shadow.data[i]).toBeGreaterThan(150);
    expect(seen.shadow.data[i]).toBeLessThanOrEqual(Math.round(255 * GLASS_THROUGH));
    expect(seen.colour.data[i]).toBeLessThan(25);
  });
  it("its highlights stay (a reflection), and its rim and frame stay as drawn", () => {
    const hi = (10 * W + 20) * 4, rim = (6 * W + 11) * 4, frame = (5 * W + 15) * 4;
    expect(seen.colour.data[hi]).toBeGreaterThan(seen.colour.data[(8 * W + 15) * 4] + 60);
    expect(seen.colour.data[rim]).toBe(150);
    expect(seen.shadow.data[frame]).toBe(0);
    expect(seen.alpha).toBe(table.alpha);
  });
  it("a piece without glass is left as it is", () => {
    expect(seeThroughGlass(table, new Uint8Array(W * H))).toBe(table);
  });
  it("a sofa behind a glass table keeps its pixels there (no hole); behind the table's frame it gives them up", () => {
    const sofa = layerOf((x, y) => (y >= 0 && y < 20 ? [30, 30, 30] : null));
    const ids = { data: Uint16Array.from({ length: W * H }, (_, p) => { const x = p % W, y = Math.floor(p / W); return top(x, y) ? 2 : y < 20 ? 1 : 0; }), keys: ["sofa", "table"] };
    const kept = keepOffOthers(sofa, ids, "sofa", () => true, undefined, glass);
    expect(kept.alpha[8 * W + 15]).toBe(1);
    expect(kept.alpha[5 * W + 15]).toBe(0);
    expect(keepOffOthers(sofa, ids, "sofa", () => true).alpha[8 * W + 15]).toBe(0);
  });
  it("the rest of a glass table answers the light as its frame, not as glass", () => {
    const g = MATERIAL_KINDS.indexOf("glass"), metal = MATERIAL_KINDS.indexOf("metal");
    const mats = Uint8Array.from({ length: W * H }, (_, p) => (glass[p] ? g : metal));
    const out = pieceScale({ materials: mats }, table.alpha, W, H);
    expect(out.materials![8 * W + 15]).toBe(metal);
  });
});
