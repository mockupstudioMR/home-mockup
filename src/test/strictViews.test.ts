import { describe, expect, it } from "vitest";
import { strictViews } from "@/journey/library/choose";
import { keyOf, rotForView, viewOf, type LibAsset, type LibKey } from "@/journey/library/pieceLibrary";
import type { PieceModel } from "@/journey/showroom3d/model";

/**
 * Monica (22 Dec 2026): layers draw strict views from the piece library (front, left, right, or its back), never
 * tilted. A piece standing at an angle had its straight library picture warped onto its turned 3D outline.
 */
const piece = (id: string, category: string, deg: number): PieceModel => ({ id, category, shape: "x", rot: (deg * Math.PI) / 180, w: 1, d: 1, h: 1, cx: 0, cz: 0, color: "#888888" } as unknown as PieceModel);
const lib = (...keys: LibKey[]) => new Map<string, LibAsset>(keys.map((k) => [keyOf(k), { key: k, pieceUrl: keyOf(k), referenceUrl: "", width: 1024, height: 1024, approved: true }]));
const all = lib(...([0, 90, 180, 270] as const).map((view) => ({ category: "chair" as const, shape: "x", view })));
const deg = (r: number) => Math.round((((r * 180) / Math.PI) % 360 + 360) % 360);

describe("library pieces only in their straight views", () => {
  it("an armchair turned 30° towards the sofa is drawn straight on (front), one at 70° side-on", () => {
    const m = strictViews({ pieces: [piece("a", "chair", 30), piece("b", "chair", 70), piece("c", "chair", -60)] }, "A", all);
    expect(m.pieces.map((p) => deg(p.rot))).toEqual([0, 90, 270]);
  });
  it("a chair with its back to the camera keeps its back view", () => {
    const m = strictViews({ pieces: [piece("a", "chair", 175)] }, "A", all);
    expect(deg(m.pieces[0].rot)).toBe(180);
  });
  it("a side the library hasn't made (nor its mirror) is drawn by the front, so the piece faces front", () => {
    const m = strictViews({ pieces: [piece("a", "chair", 80)] }, "A", lib({ category: "chair", shape: "x", view: 0 }));
    expect(deg(m.pieces[0].rot)).toBe(0);
    const mirrored = strictViews({ pieces: [piece("a", "chair", 80)] }, "A", lib({ category: "chair", shape: "x", view: 270 }));
    expect(deg(mirrored.pieces[0].rot)).toBe(90);
  });
  it("on every wall the turned piece shows exactly that view", () => {
    for (const wall of ["A", "B", "C", "D"] as const) for (const view of [0, 90, 180, 270] as const) {
      const p = piece("a", "chair", 13);
      expect(viewOf({ rot: rotForView(p.rot, wall, view) }, wall)).toBe(view);
    }
  });
  it("pieces already square to the wall, and rugs, are left exactly as they are", () => {
    const room = { pieces: [piece("a", "chair", 90), piece("r", "rug", 20)] };
    expect(strictViews(room, "A", all)).toBe(room);
  });
});
