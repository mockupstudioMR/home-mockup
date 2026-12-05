import { describe, expect, it } from "vitest";
import { EMPTY, type JourneyState, type LayoutItem } from "@/journey/state";
import { buildModel, productSize } from "@/journey/showroom3d/model";
import { factsOf, rankPieces } from "@/journey/shopPieces";

// a sofa against wall A of a 4.7 × 4.8 m room: 45% of 4.7 m = 2.12 m wide, 19% of 4.8 m = 0.91 m deep
const sofa: LayoutItem = { label: "3-seat sofa", kind: "sofa", x: 30, y: 1, w: 45, h: 19 };
const room = (sizeCm?: { w: number; d: number; h: number | null }) => ({
  ...EMPTY,
  room: { ...EMPTY.room, widthM: 4.7, lengthM: 4.8, ceilingM: 2.6 },
  layouts: [{ id: "L", name: "L", zones: [], notes: [], items: [sofa] }],
  chosenLayout: 0,
  walls: { A: { role: "Sofa", status: "kept", items: [{ n: 1, group: "furniture", name: "Sofa", note: "", action: "Buy", x: 50, y: 70, ref: "lay-0", choice: { name: "Velluto", productId: "p1", ...(sizeCm ? { sizeCm } : {}) } }] } },
} as unknown as JourneyState);

describe("a shop product's real size reaches the 3D room (and so its wall layer)", () => {
  it("finds the size of the product picked for a layout piece", () => {
    expect(productSize(room({ w: 240, d: 98, h: 80 }), "lay-0")).toEqual({ w: 240, d: 98, h: 80 });
    expect(productSize(room(), "lay-0")).toBeNull();
    expect(productSize(room({ w: 240, d: 98, h: 80 }), "lay-1")).toBeNull();
  });
  it("the piece takes the product's width, depth and height on the same centre", () => {
    const planned = buildModel(room()).pieces[0], real = buildModel(room({ w: 240, d: 98, h: 80 })).pieces[0];
    expect(real.w).toBeCloseTo(2.4);
    expect(real.d).toBeCloseTo(0.98);
    expect(real.h).toBeCloseTo(0.8);
    expect(real.cx).toBeCloseTo(planned.cx);
    expect(real.toCm - real.fromCm).toBe(Math.round(planned.toCm - planned.fromCm + (240 - planned.w * 100)));
  });
  it("against its wall it keeps its back to the wall, and stays on the wall", () => {
    const planned = buildModel(room()).pieces[0], real = buildModel(room({ w: 240, d: 130, h: 80 })).pieces[0];
    expect(real.cz - real.d / 2).toBeCloseTo(planned.cz - planned.d / 2);
    const wide = { ...room({ w: 400, d: 98, h: 80 }), layouts: [{ id: "L", name: "L", zones: [], notes: [], items: [{ ...sofa, x: 1 }] }] } as JourneyState;
    const p = buildModel(wide).pieces[0];
    expect(p.fromCm).toBeGreaterThanOrEqual(0);
    expect(p.toCm).toBeLessThanOrEqual(470);
    expect(p.cx - p.w / 2).toBeGreaterThanOrEqual(-0.01);
  });
  it("keeps the planned size when the product's is far off it (a misread page or another piece)", () => {
    const planned = buildModel(room()).pieces[0], odd = buildModel(room({ w: 30, d: 30, h: 40 })).pieces[0];
    expect(odd.w).toBeCloseTo(planned.w);
    expect(odd.h).toBeCloseTo(planned.h);
  });
});

describe("catalogue products carry their size and kind to step 5", () => {
  it("reads them from the product's metadata, checked", () => {
    expect(factsOf({ size_cm: { w: 220, d: 95, h: 82 }, kind: "3-seat sofa" })).toEqual({ sizeCm: { w: 220, d: 95, h: 82 }, kind: "3-seat sofa" });
    expect(factsOf({ size_cm: { w: 2, d: 1, h: 1 } })).toEqual({});
    expect(factsOf(null)).toEqual({});
  });
  it("a ranked piece has them", () => {
    const rows = [{ id: "a", name: "Velluto sofa", type: "sofa", description: null, price: 900, currency: "EUR", image_urls: ["https://s/a.jpg"], source_url: "https://s/a", metadata: { size_cm: { w: 220, d: 95, h: 82 }, kind: "sofa" } }];
    expect(rankPieces(rows, "sofa", [], null)[0]).toMatchObject({ id: "a", sizeCm: { w: 220, d: 95, h: 82 }, kind: "sofa" });
  });
});
