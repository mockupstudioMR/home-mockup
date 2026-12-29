import { describe, expect, it } from "vitest";
import { EMPTY, type JourneyState, type WallPlan } from "@/journey/state";
import { composeWalls } from "@/journey/screens/Step8";
import { buyList, hasNumbers, tally, toCsv, wallRows, type BuyRow } from "@/journey/buylist";
import { imageSources, layerName, libraryPicture, pieceKinds } from "@/journey/itemImages";
import type { LibAsset } from "@/journey/library/pieceLibrary";
import { makeBuyingPdf, pdfName } from "@/journey/buyPdf";

const room: JourneyState = {
  ...EMPTY,
  houseState: "core-shell",
  room: { wallPhotos: [], widthM: 3.75, lengthM: 4.9 },
  keeping: [{ id: "k1", name: "Upright piano", photos: [], measured: true, w: 150, d: 60, h: 125, wall: "B", pos: 50, fixedSpot: true }],
  placements: [{ id: "w1", kind: "windows", n: 1, wall: "C", pos: 50 }],
  layouts: [{ id: "l1", name: "Relax", zones: [], notes: [], items: [{ label: "Curved sofa", kind: "sofa", x: 14.1, y: 4.8, w: 70.4, h: 17 }, { label: "Chair", kind: "chair", x: 7.7, y: 74.5, w: 22.5, h: 17 }] }],
  chosenLayout: 0,
};
const flow = (walls: Record<string, WallPlan> = composeWalls(room)): JourneyState => ({ ...room, wallFlow: true, walls });

describe("Make it happen · sizes", () => {
  it("gives every designed piece its size from the design, and the picked product's real size first", () => {
    const walls = composeWalls(room);
    const sofa = walls.A.items.find((i) => i.ref === "lay-0")!;
    const picked = { ...walls, A: { ...walls.A, items: walls.A.items.map((i) => (i === sofa ? { ...i, note: "", choice: { name: "Velvet sofa", sizeCm: { w: 228, d: 96, h: 82 } } } : i)) } };
    const rows = wallRows(flow(picked));
    expect(rows.find((r) => r.name === "Velvet sofa")).toMatchObject({ size: "228 × 96 × 82", ref: "lay-0" });
    for (const r of rows.filter((r) => r.ref?.startsWith("lay-"))) expect(hasNumbers(r.size)).toBe(true);
  });

  it("confirms a size only when it has numbers, and a confirmed size counts", () => {
    const base = buyList(flow());
    const withSize = base.find((r) => hasNumbers(r.size))!;
    const without = base.find((r) => !hasNumbers(r.size))!;
    const s = { ...flow(), buyEdits: { [withSize.id]: { confirmed: true }, [without.id]: { confirmed: true } } };
    const rows = buyList(s);
    expect(rows.find((r) => r.id === withSize.id)!.confirmed).toBe(true);
    expect(rows.find((r) => r.id === without.id)!.confirmed).toBe(false); // "Example size" can't be confirmed
    expect(tally(rows).confirmed).toBe(1);
    expect(toCsv(rows).split("\n")[0]).toContain("Size confirmed");
  });
});

describe("Make it happen · pictures", () => {
  it("takes a piece's picture from its wall's layers, with the option picked there", () => {
    const s: JourneyState = {
      ...flow(),
      showroom: { edits: {}, scenes: { A: { status: "ready", key: "k", manifestUrl: "https://x/m.json", at: "" } }, picks: { A: { "lay-0": 2 } } },
    };
    const rows = buyList(s);
    const src = imageSources(s, rows).find((x) => x.layer === "lay-0");
    expect(src).toMatchObject({ manifestUrl: "https://x/m.json", pick: 2 });
    expect(layerName("keep-a.b")).toBe("keep-a-b");
    // a row with its own picture (a picked product) needs none
    expect(imageSources(s, rows.map((r) => ({ ...r, image: "/p.jpg" })))).toHaveLength(0);
  });
});

describe("Make it happen · pictures before any wall is made", () => {
  it("finds each piece's kind and shape, so the piece library's picture of it can be shown", () => {
    const s = flow();
    const rows = buyList(s);
    const kinds = pieceKinds(s, rows);
    const sofa = rows.find((r) => r.ref === "lay-0")!;
    expect(kinds[sofa.id].category).toBe("sofa");
    expect(kinds[sofa.id].shape).toBeTruthy();
    // finishes and sockets keep their swatch
    expect(rows.filter((r) => r.tab === "finishes" && !r.ref).some((r) => kinds[r.id])).toBe(false);
    const asset = (category: string, shape: string, view: number, url: string) => [`${category}:${shape}:${view}`, { key: { category, shape, view }, pieceUrl: url, referenceUrl: "", width: 1, height: 1, approved: true }] as [string, LibAsset];
    const lib = new Map<string, LibAsset>([asset("sofa", "other-shape", 0, "/other.png"), asset("sofa", kinds[sofa.id].shape!, 90, "/side.png"), asset("sofa", kinds[sofa.id].shape!, 0, "/front.png")]);
    expect(libraryPicture(lib, kinds[sofa.id])).toBe("/front.png");
    expect(libraryPicture(lib, { category: "sofa", shape: "nope" })).toBe("/other.png");
    expect(libraryPicture(lib, { category: "bed" })).toBeUndefined();
  });

  it("marks a palette sample as a stand-in, not a picture of the item", () => {
    const s = { ...flow(), moodboard: { feels: [], palette: [{ name: "Walnut", hex: "#5A3A22", image: "/walnut.jpg" }] } } as unknown as JourneyState;
    const curtains = buyList(s).find((r) => r.id === "curtains")!;
    expect(curtains).toMatchObject({ image: "/walnut.jpg", swatch: true });
  });
});

describe("Make it happen · PDF", () => {
  it("lists every item with its picture, size and whether it is confirmed", async () => {
    const rows: BuyRow[] = [
      { id: "a", tab: "furniture", name: "Velvet sofa", qty: "1", size: "228 × 96 × 82", wall: "A", action: "Buy", status: "Chosen", image: "https://x/sofa.webp", confirmed: true },
      { id: "b", tab: "furniture", name: "Armchair", qty: "1", size: "80 × 85 × 85", wall: "C", action: "Buy", colour: "#6E3550" },
      { id: "c", tab: "finishes", name: "Sockets", qty: "4", size: "Standard plate", wall: "All", action: "Buy" },
    ];
    const loaded: string[] = [];
    const px = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";
    const doc = await makeBuyingPdf({ title: "Living room — buying list", rows, tbc: ["Costs"] }, async (u) => (loaded.push(u), { data: px, width: 1, height: 1 }));
    const out = doc.output();
    expect(loaded).toEqual(["https://x/sofa.webp"]);
    for (const t of ["Velvet sofa", "Armchair", "Sockets", "228 × 96 × 82", "1 of 3 sizes confirmed", "To confirm", "Confirmed", "Still TBC"]) expect(out).toContain(t);
    expect(out).toContain("/Subtype /Image");
    expect(pdfName("Living room — buying list")).toBe("living-room-buying-list.pdf");
  });
});
