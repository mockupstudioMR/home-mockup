import { describe, expect, it } from "vitest";
import { libraryChoices } from "@/journey/library/choose";
import { keyOf, type LibAsset, type LibKey } from "@/journey/library/pieceLibrary";
import type { WallItem } from "@/journey/wallScenes/items";

const asset = (k: LibKey): LibAsset => ({ key: k, pieceUrl: `p/${keyOf(k)}`, referenceUrl: `r/${keyOf(k)}`, width: 1024, height: 1024, approved: true });
const lib = new Map([asset({ category: "sofa", shape: "straight", view: 0 }), asset({ category: "sofa", shape: "curved", view: 0 }), asset({ category: "lamp", shape: "arc", view: 0 })].map((a) => [keyOf(a.key), a]));
const item = (id: string, title: string): WallItem => ({ id, title, group: "furniture", current: title, mainName: title, alts: [] });
const piece = (id: string, category: string, shape: string) => ({ id, category, shape, rot: 0, color: "#9BAA8F" });
const model = {
  pieces: [piece("s", "sofa", "curved"), piece("l", "lamp", "globe"), piece("p", "piano", "upright"), piece("b", "bed", "panel")],
  extras: [{ id: "art", name: "Art" }],
  palette: [{ name: "Sage", hex: "#9BAA8F" }, { name: "Oak", hex: "#A07850" }, { name: "Linen", hex: "#E9E2D6" }],
} as never;

describe("walls from the piece library show only the library's pieces", () => {
  const items = ["s", "l", "p", "b", "art", "walls"].map((id) => item(id, id === "walls" ? "Wall colour" : id.toUpperCase()));
  const { choice, leftOut } = libraryChoices(items, model, "A", lib);

  it("a piece whose kind has library pieces gets its own style, else another style of its kind", () => {
    expect(choice.get("s")![0].key.shape).toBe("curved");
    expect(choice.get("l")![0].key).toEqual({ category: "lamp", shape: "arc", view: 0 }); // no globe lamp: the arc one, resized and recoloured
  });
  it("its alternatives are the library's other styles, then the moodboard's other colours", () => {
    expect(choice.get("s")!.map((o) => `${o.key.shape} ${o.colour}`)).toEqual(["curved #9BAA8F", "straight #9BAA8F", "curved #A07850", "curved #E9E2D6"]);
    expect(items.find((i) => i.id === "s")!.alts.map((a) => a.target)).toEqual(["library sofa:straight:0", "library sofa:curved:0", "library sofa:curved:0"]);
  });
  it("a kind the library has nothing of, and what hangs on the wall, is left out, never made another way", () => {
    expect(leftOut.sort()).toEqual(["ART", "B", "P"]);
    expect(items.map((i) => i.id)).toEqual(["s", "l", "walls"]); // surfaces stay
    expect(choice.has("p") || choice.has("b")).toBe(false);
  });
});
