/**
 * The benchmark rooms: real journey states (sizes, doors, a chosen layout), so the 3D model, the camera angles and
 * the layer order come from the app's own code. Each one stresses something layers get wrong: pieces in front of
 * each other (coffee table before the sofa, chairs round a table), thin legs, rugs under furniture, a bed with
 * nightstands, a desk with its chair, tall pieces against a wall. Positions are % of the room (x across, y deep).
 * Add a room here when a real wall shows a problem the benchmark doesn't cover yet.
 */
import { EMPTY, type JourneyState, type LayoutItem } from "@/journey/state";

/** A shop product picked in step 5 for layout piece `i` (lay-i), with its real size from its shop page (cm). */
type Pick = { i: number; name: string; sizeCm: { w: number; d: number; h: number | null } };
const picks = (ps: Pick[]) => ({
  A: { role: "Shop pieces", status: "kept", items: ps.map((p, n) => ({ n: n + 1, group: "furniture", name: p.name, note: "", action: "Buy", x: 50, y: 50, ref: `lay-${p.i}`,
    choice: { name: p.name, image: `https://shop.example/${n}.jpg`, productId: `00000000-0000-4000-8000-00000000000${n + 1}`, sizeCm: p.sizeCm } })) },
});

type Swatch = { name: string; hex: string; use: string };
const BENCH_PALETTE: Swatch[] = [{ name: "Linen", hex: "#E9E2D6", use: "Walls" }, { name: "Oak", hex: "#A07850", use: "Wood, floor" }, { name: "Sage", hex: "#9BAA8F", use: "Fabric" }];

const room = (name: string, w: number, l: number, items: LayoutItem[], placements: unknown[] = [], picked: Pick[] = [], palette: Swatch[] = BENCH_PALETTE) => ({
  name,
  state: {
    ...EMPTY,
    ...(picked.length ? { walls: picks(picked) } : {}),
    room: { ...EMPTY.room, widthM: w, lengthM: l, ceilingM: 2.6 },
    placements,
    layouts: [{ id: "L", name: "L", zones: [], notes: [], items }],
    chosenLayout: 0,
    moodboard: { name: "Benchmark", feels: [], palette },
  } as unknown as JourneyState,
});

export const CASES = [
  room("living", 4.7, 4.8, [
    { label: "3-seat sofa", kind: "sofa", x: 28, y: 1, w: 44, h: 19, group: "living-lounge" },
    { label: "Armchair", kind: "chair", x: 8, y: 24, w: 15, h: 16, group: "living-lounge" },
    { label: "Coffee table", kind: "table", x: 38, y: 27, w: 24, h: 11, group: "living-lounge" },
    { label: "Rug", kind: "rug", x: 22, y: 16, w: 56, h: 30, group: "living-lounge" },
    { label: "Side table", kind: "side table", x: 74, y: 3, w: 9, h: 9 },
    { label: "Floor lamp", kind: "floor lamp", x: 18, y: 2, w: 7, h: 7 },
    { label: "Sideboard", kind: "sideboard", x: 30, y: 90, w: 40, h: 9 },
  ], [{ id: "d1", kind: "doors", n: 1, wall: "D", pos: 80 }]),
  room("dining", 4.2, 5.0, [
    { label: "Dining table", kind: "dining table", x: 35, y: 35, w: 30, h: 22 },
    { label: "Dining chair", kind: "dining chair", x: 37, y: 27, w: 10, h: 9 },
    { label: "Dining chair", kind: "dining chair", x: 53, y: 27, w: 10, h: 9 },
    { label: "Dining chair", kind: "dining chair", x: 37, y: 58, w: 10, h: 9 },
    { label: "Dining chair", kind: "dining chair", x: 53, y: 58, w: 10, h: 9 },
    { label: "Sideboard", kind: "sideboard", x: 25, y: 1, w: 50, h: 10 },
    { label: "Plant", kind: "plant", x: 85, y: 2, w: 10, h: 9 },
  ], [{ id: "d1", kind: "doors", n: 1, wall: "C", pos: 20 }]),
  room("bedroom", 4.0, 4.4, [
    { label: "Double bed", kind: "bed", x: 30, y: 1, w: 40, h: 47 },
    { label: "Nightstand", kind: "nightstand", x: 19, y: 1, w: 10, h: 9 },
    { label: "Nightstand", kind: "nightstand", x: 71, y: 1, w: 10, h: 9 },
    { label: "Rug", kind: "rug", x: 22, y: 30, w: 56, h: 30 },
    { label: "Wardrobe", kind: "wardrobe", x: 1, y: 60, w: 14, h: 35 },
    { label: "Desk", kind: "desk", x: 60, y: 88, w: 30, h: 11 },
    { label: "Desk chair", kind: "desk chair", x: 70, y: 76, w: 11, h: 10 },
  ], [{ id: "d1", kind: "doors", n: 1, wall: "C", pos: 20 }]),
  room("living-dining", 5.2, 6.0, [
    { label: "Corner sofa", kind: "sofa", x: 5, y: 1, w: 50, h: 17, group: "living-lounge" },
    { label: "Coffee table", kind: "table", x: 18, y: 22, w: 22, h: 10, group: "living-lounge" },
    { label: "Rug", kind: "rug", x: 6, y: 14, w: 48, h: 26, group: "living-lounge" },
    { label: "Tv unit", kind: "tv unit", x: 12, y: 92, w: 34, h: 7 },
    { label: "Dining table", kind: "dining table", x: 65, y: 45, w: 22, h: 18 },
    { label: "Dining chair", kind: "dining chair", x: 66, y: 38, w: 9, h: 7 },
    { label: "Dining chair", kind: "dining chair", x: 77, y: 38, w: 9, h: 7 },
    { label: "Dining chair", kind: "dining chair", x: 66, y: 64, w: 9, h: 7 },
    { label: "Dining chair", kind: "dining chair", x: 77, y: 64, w: 9, h: 7 },
    { label: "Bookcase", kind: "bookcase", x: 90, y: 5, w: 9, h: 25 },
  ], [{ id: "d1", kind: "doors", n: 1, wall: "C", pos: 85 }]),
  // shop products picked in step 5, their real sizes off the plan's: a longer sofa, a lower round coffee table, a
  // taller bookcase, a smaller armchair (the 3D room takes each product's size; the library method shows each as
  // its own piece, made from a sketch at that size)
  room("shop", 4.8, 5.0, [
    { label: "3-seat sofa", kind: "sofa", x: 25, y: 1, w: 46, h: 19, group: "living-lounge" },
    { label: "Coffee table", kind: "table", x: 36, y: 27, w: 24, h: 12, group: "living-lounge" },
    { label: "Armchair", kind: "chair", x: 74, y: 8, w: 16, h: 16, group: "living-lounge" },
    { label: "Bookcase", kind: "bookcase", x: 3, y: 1, w: 18, h: 8 },
  ], [{ id: "d1", kind: "doors", n: 1, wall: "C", pos: 70 }], [
    { i: 0, name: "Velluto sofa", sizeCm: { w: 248, d: 98, h: 78 } },
    { i: 1, name: "Orbit coffee table", sizeCm: { w: 100, d: 70, h: 34 } },
    { i: 2, name: "Nook armchair", sizeCm: { w: 66, d: 70, h: 92 } },
    { i: 3, name: "Tall bookcase", sizeCm: { w: 80, d: 36, h: 210 } },
  ]),
  // the rendering reference scene (10 Dec 2026, Monica's screenshot): a plum three-seat sofa between two rust
  // wingback armchairs that stand in front of its ends, a round pedestal coffee table on a beige rug, a garden door
  // on the same wall, a dark floor. Hard for layers: dark plum and rust against a dark floor, the armchairs over the
  // sofa's arms, the table in front of the sofa's seat
  room("reference", 5.0, 5.0, [
    { label: "3-seat sofa", kind: "sofa", x: 27, y: 1, w: 46, h: 19, group: "living-lounge" },
    { label: "Wingback armchair", kind: "chair", x: 12, y: 13, w: 16, h: 16, group: "living-lounge" },
    { label: "Wingback armchair", kind: "chair", x: 72, y: 13, w: 16, h: 16, group: "living-lounge" },
    { label: "Round coffee table", kind: "table", x: 40, y: 26, w: 20, h: 14, group: "living-lounge" },
    { label: "Rug", kind: "rug", x: 24, y: 15, w: 52, h: 32, group: "living-lounge" },
  ], [{ id: "d1", kind: "doors", n: 1, wall: "A", pos: 86 }], [], [
    { name: "Plaster white", hex: "#F1EEE8", use: "Walls" },
    { name: "Dark walnut", hex: "#3A2A20", use: "Floor" },
    { name: "Natural oak", hex: "#C9A67A", use: "Wood" },
    { name: "Plum velvet", hex: "#4E1757", use: "Sofa" },
    { name: "Burnt orange", hex: "#A8461C", use: "Armchair accent" },
    { name: "Beige jute", hex: "#D6C39E", use: "Rug" },
  ]),
  // Monica's live wall (14 Dec 2026, /journey/5/wall/A, rebuilt from her screenshot): an emerald curved sofa against
  // a terracotta wall, two mustard tub chairs in front of its ends, a two-drum coffee table on a blush rug, a
  // half-glass garden door on the same wall. Hard for layers: the tub chairs over the sofa's curve, the drum pair in
  // front of the seat, a white door next to the wall paint
  room("terracotta", 5.0, 5.0, [
    { label: "Curved sofa", kind: "sofa", x: 25, y: 1, w: 48, h: 20, group: "living-lounge" },
    { label: "Tub armchair", kind: "chair", x: 3, y: 14, w: 17, h: 17, group: "living-lounge" },
    { label: "Tub armchair", kind: "chair", x: 70, y: 14, w: 17, h: 17, group: "living-lounge" },
    { label: "Drum coffee table", kind: "table", x: 34, y: 27, w: 24, h: 12, group: "living-lounge" },
    { label: "Rug", kind: "rug", x: 17, y: 20, w: 50, h: 30, group: "living-lounge" },
  ], [{ id: "d1", kind: "doors", n: 1, wall: "A", pos: 84 }], [], [
    { name: "Terracotta", hex: "#B44B3A", use: "Walls" },
    { name: "Walnut", hex: "#5A3A26", use: "Floor" },
    { name: "Emerald velvet", hex: "#1F4A3A", use: "Sofa" },
    { name: "Mustard", hex: "#D9B43C", use: "Armchair accent" },
    { name: "Blush", hex: "#B97C7C", use: "Rug" },
    { name: "Travertine", hex: "#E8E2D6", use: "Coffee table" },
  ]),
];
