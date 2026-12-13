import { describe, expect, it } from "vitest";
import { layerFacts } from "@/journey/wallScenes/layerFacts";
import type { PieceModel } from "@/journey/showroom3d/model";
import type { CompositionItem } from "@/journey/wallScenes/composition";

/** Step 3 of the layer algorithm: each piece's layer saves its size, depth, place, shape and material. */
const sofa = { id: "lay-1", name: "3-seat sofa", category: "sofa", kept: false, cx: 2, cz: 0.5, w: 2.2, d: 0.92, h: 0.84, rot: 0, wall: "A", onWall: true, gap: 0.08,
  fromCm: 90, toCm: 310, color: "#6B3A5A", colorFrom: "palette", fabric: "velvet", shape: "curved", shapeName: "Curved", described: "", matched: true, edited: false } as unknown as PieceModel;
const at = { key: "lay-1", zOrder: 22, depthBand: 2 } as CompositionItem;

describe("a piece's layer knows what it is", () => {
  it("saves its real size, its depth and drawing order, its place, shape and material", () => {
    const f = layerFacts(sofa, at, [12.34, 40, 50.05, 30], true)!;
    expect(f.sizeCm).toEqual({ w: 220, d: 92, h: 84 });
    expect(f.depth).toEqual({ fromWallCm: 8, zOrder: 22, depthBand: 2 });
    expect(f.place).toEqual({ fromCm: 90, toCm: 310, outline: [12.3, 40, 50.1, 30] });
    expect(f.shape).toEqual({ key: "curved", name: "Curved" });
    expect(f.material).toEqual({ colour: "#6B3A5A", fabric: "velvet", recoloured: true });
    expect(JSON.parse(JSON.stringify(f))).toEqual(f); // stored as JSON in the manifest
  });
  it("is nothing for what isn't a piece (walls, floor, doors)", () => {
    expect(layerFacts(undefined, at, undefined, false)).toBeNull();
  });
});
