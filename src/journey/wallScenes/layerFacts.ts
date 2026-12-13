/**
 * Step 3 of the layer algorithm ("make layers intelligent"): every piece's layer carries what it is, saved with it in
 * the wall's manifest, so the viewer, exports, the photoreal pass and later edits (a swap, a new size, relighting)
 * read it from the layer instead of guessing from pixels:
 *   size      the piece's real size (cm: width along its front, depth, height), from the 3D room
 *   depth     where it stands: cm out from its wall, its drawing order and depth band (what is drawn over what)
 *   place     where it sits along the wall (cm, as seen from inside the room) and its outline box in the picture (%)
 *   shape     its shape in the library (key and name), and its category
 *   material  its colour, its fabric when upholstered, and whether the person's colours dye it
 */
import type { PieceModel } from "../showroom3d/model";
import type { CompositionItem } from "./composition";

export type LayerFacts = {
  category: string;
  sizeCm: { w: number; d: number; h: number };
  depth: { fromWallCm: number; zOrder: number; depthBand: number };
  place: { fromCm: number; toCm: number; outline?: [number, number, number, number] };
  shape: { key: string; name: string };
  material: { colour: string; fabric?: string; recoloured: boolean };
};

const cm = (m: number) => Math.round(m * 100);
const r1 = (n: number) => Math.round(n * 10) / 10;

/** The facts of one piece's layer; null for what isn't a piece (walls, floor, doors, a free spot). */
export function layerFacts(p: PieceModel | undefined, at: CompositionItem | undefined, outline: [number, number, number, number] | undefined, recoloured: boolean): LayerFacts | null {
  if (!p) return null;
  return {
    category: p.category,
    sizeCm: { w: cm(p.w), d: cm(p.d), h: cm(p.h) },
    depth: { fromWallCm: cm(p.gap ?? 0), zOrder: at?.zOrder ?? 10, depthBand: at?.depthBand ?? 2 },
    place: { fromCm: Math.round(p.fromCm), toCm: Math.round(p.toCm), ...(outline ? { outline: outline.map(r1) as [number, number, number, number] } : {}) },
    shape: { key: p.shape, name: p.shapeName },
    material: { colour: p.color, ...(p.fabric ? { fabric: p.fabric } : {}), recoloured },
  };
}
