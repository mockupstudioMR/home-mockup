/**
 * The layer algorithm (Monica's 7 steps), in one place. A library wall (runner.ts fromTheLibrary) runs it:
 *
 *   1. Create the room        camera, perspective, dimensions and the light sources, configurable
 *                             (showroom3d: renderGuide, roomFrom3D; the light: roomLight.ts, s.roomLight)
 *   2. Materials              each piece's material (the library piece, or the picked shop product) and the
 *                             background's (surface library); upholstery in the person's colours      → step2Material
 *   3. Intelligent layers     each layer saves its size, depth, shape and material (layerFacts.ts, in the manifest)
 *   4. Assemble the room      dimensions, perspective and scale (placed on its 3D outline), layer order (drawn back
 *                             to front, kept off the pieces in front), clean edges          → step4Scale, step4Order, step4Edges
 *   5. Generate shadows       contact shadow from its outline + its real shadow from the room's light → step5Shadows
 *   6. Harmonise lights       every piece lit as if by the room's one light: studio light swapped for the room's,
 *                             surface by surface, then the light where it stands, the sun, the photo finish → step6Light
 *   7. AI finish              "Make it photoreal", only on click (services.ts photorealWall), told the room's light
 *
 * `pieceLayer` runs steps 2, 4, 5 and 6 for one piece, in the order that keeps them right: placed first (4: scale,
 * so the material, light and shadow work on the piece where it stands), material (2), light (6), shadows (5), then
 * kept off the pieces in front (4: order: the shadows too) and its edges softened (4). The layer quality benchmark
 * runs the same function (quality/layerBench.ts), so what is measured is what the app does.
 */
import { castShadow, combineShade, featherEdge, keepOffOthers, mendNotches, photoFinish, placePiece, recolour, relightBySurface, relit, withRoomShadow } from "../library/compose";
import { inSun, PIECE_SUN } from "./roomFrom3D";
import { dyeMaterial, materialDetail, materialLook, type DetailMap, type MaterialKind } from "../library/materials";
import type { PxBox, Rgba } from "./layers";

export const LAYER_ALGORITHM = [
  { step: 1, name: "Create the room", what: "camera, perspective, dimensions, light sources (configurable)" },
  { step: 2, name: "Materials", what: "each piece's material and the background's" },
  { step: 3, name: "Intelligent layers", what: "each layer saves its dimensions, depth, shape, material" },
  { step: 4, name: "Assemble the room", what: "dimensions, perspective, scale, layer order" },
  { step: 5, name: "Generate shadows", what: "contact shadow and the shadow from the room's light" },
  { step: 6, name: "Harmonise lights", what: "every piece lit as if by the room's one light source" },
  { step: 7, name: "AI finish", what: "enhance the assembled picture, on click" },
] as const;

export type Layer = { colour: Rgba; alpha: Float32Array; shadow: Rgba };
type V3 = readonly [number, number, number];

/** Step 4 (scale): the piece's picture on its place in the room, lined up with its 3D outline. */
export const step4Scale = (src: Rgba, target: PxBox, W: number, H: number, flip = false, shape?: ArrayLike<number>) => {
  const placed = placePiece(src, target, W, H, flip, shape);
  // its rough edge mended inside its 3D outline (no dark ragged rim of room and shadow through the notches)
  return shape ? mendNotches(placed, shape, W, H) : placed;
};

/**
 * Step 2 (material): upholstery and rugs in the person's colour (`hex`), or the piece as it is. With the 3D room's
 * materials, only the upholstery is dyed: never a part it says is wood, metal, stone or glass.
 */
export const step2Material = (colour: Rgba, alpha: Float32Array, hex?: string | null, materials?: ArrayLike<number>) => (hex ? (materials ? dyeMaterial(colour, alpha, hex, materials) : recolour(colour, alpha, hex)) : colour);

export type LightInput = {
  /** The room's surface directions (Guide.normals) and its light as the camera sees it (Guide.light). */
  normals?: ArrayLike<number>; light?: V3;
  /** The light the piece's picture was made in (LIB_LIGHT; mirrored for a mirrored piece). */
  studio?: V3;
  /** The room's light colour (a configured sun; roomLight.ts lightTint), luminance 1. */
  tint?: V3;
  /** The 3D room's material at each pixel (Guide.materials): each part answers the light as its material does. */
  materials?: ArrayLike<number>;
  /** The floor's colour, bounced onto the parts facing down. */
  floor?: V3;
  /** Every pixel's place in the room (Guide.positions) and the materials' real textures (loadDetailMaps). */
  positions?: ArrayLike<number>; detail?: Partial<Record<MaterialKind, DetailMap>>;
  /** How bright the room is where the piece stands, against the room's middle (and the exposure): a factor, or
   * worked out from where the piece is. */
  level?: number | ((alpha: Float32Array) => number);
  /** Where the sun falls on the piece (or on the floor, for a flat piece), 0–1 per pixel. */
  sun?: Float32Array; flat?: boolean;
  /** The photo's look (tone curve, finish). */
  finish?: boolean;
};
/** Step 6: the piece lit as if by the room's own light. */
export function step6Light(colour: Rgba, alpha: Float32Array, l: LightInput): Rgba {
  let c = l.normals && l.light && l.studio ? relightBySurface(colour, alpha, l.normals, l.studio, l.light, undefined, l.tint) : colour;
  if (l.materials && l.positions && l.detail) c = materialDetail(c, alpha, l.materials, l.positions, l.detail, l.light);
  if (l.materials) c = materialLook(c, alpha, l.materials, { normals: l.normals, light: l.light, floor: l.floor });
  if (l.level !== undefined) c = relit(c, alpha, typeof l.level === "number" ? l.level : l.level(alpha));
  if (l.sun) c = l.flat ? inSun(c, l.sun, [alpha]) : inSun(c, l.sun, [alpha], PIECE_SUN);
  return l.finish ? photoFinish(c, alpha) : c;
}

/** Step 5: its contact shadow from its outline, and its real shadows from the room's light (key light, sun). */
export function step5Shadows(alpha: Float32Array, W: number, H: number, flat: boolean, room?: (Uint8Array | undefined)[], own?: ArrayLike<number>): Rgba {
  let sh = castShadow(alpha, W, H, flat ? "flat" : "standing");
  for (const r of room ?? []) sh = withRoomShadow(sh, r, own);
  return sh;
}

export type OrderInput = { ids: { data: Uint16Array; keys: string[] }; id: string; isStanding: (id: string) => boolean; own?: Uint8Array };
/** Step 4 (order): kept off the pieces in front of it, as the 3D room shows them, inside its own whole outline. */
export const step4Order = (layer: Layer, o: OrderInput) => keepOffOthers(layer, o.ids, o.id, o.isStanding, o.own);

/** Step 4 (edges): soft edges against the room, never against another piece. */
export const step4Edges = (layer: Layer, others?: (p: number) => boolean) => featherEdge(layer, others);

/** Step 5: the other pieces' shadows where this piece's 3D outline is but its picture isn't (see othersShadows). */
export function shadeOwnGaps(layer: Layer, o: OrderInput, others: (Uint8Array | undefined)[]): Rgba {
  const sh: Rgba = { ...layer.shadow, data: new Uint8ClampedArray(layer.shadow.data) };
  const me = o.ids.keys.indexOf(o.id) + 1;
  if (!me) return sh;
  for (let p = 0; p < layer.alpha.length; p++) {
    if (o.ids.data[p] !== me || layer.alpha[p] >= 0.5) continue;
    let k = 1;
    for (const s of others) if (s) k *= s[p] / 255;
    if (k >= 1) continue;
    const i = p * 4, v = combineShade(sh.data[i], Math.round(255 * k));
    sh.data[i] = sh.data[i + 1] = sh.data[i + 2] = v;
  }
  return sh;
}

export type PieceInput = {
  src: Rgba; target: PxBox; W: number; H: number; flip?: boolean;
  /** The piece's whole outline in the 3D room (Guide.alone): its shape for step 4, and where its own shadow is. */
  outline?: Uint8Array;
  flat?: boolean;
  colourTo?: string | null;
  light?: LightInput;
  roomShadows?: (Uint8Array | undefined)[];
  /**
   * The other pieces' shadows from the room's light (their 3D shadows): each keeps its shadow off this piece's whole
   * 3D outline, so where this piece's real picture leaves that outline open (a photo's own shape, its proportions
   * kept, gaps between legs) the room would show unshadowed, a pale ghost of the 3D shape. This piece's shadow image
   * puts them back there.
   */
  othersShadows?: (Uint8Array | undefined)[];
  order?: OrderInput;
  edges?: boolean | ((p: number) => boolean);
  /** Keep a picture after each step (the step-by-step view). */
  stages?: boolean;
};
export type PieceStage = { step: number; name: string; layer: Layer };

/** One piece through steps 4 (scale), 2, 6, 5, 4 (order, edges): its layer, and each stage when asked. */
export function pieceLayer(p: PieceInput): Layer & { stages: PieceStage[] } {
  const stages: PieceStage[] = [];
  const keep = (step: number, name: string, layer: Layer) => { if (p.stages) stages.push({ step, name, layer: { colour: { ...layer.colour, data: new Uint8ClampedArray(layer.colour.data) }, alpha: Float32Array.from(layer.alpha), shadow: { ...layer.shadow, data: new Uint8ClampedArray(layer.shadow.data) } } }); };
  const blank = (): Rgba => ({ data: new Uint8ClampedArray(p.W * p.H * 4).fill(255), width: p.W, height: p.H });
  const placed = step4Scale(p.src, p.target, p.W, p.H, !!p.flip, p.outline);
  keep(4, "placed at its size and perspective", { ...placed, shadow: blank() });
  const coloured = step2Material(placed.colour, placed.alpha, p.colourTo, p.light?.materials);
  keep(2, "its material", { colour: coloured, alpha: placed.alpha, shadow: blank() });
  const lit = p.light ? step6Light(coloured, placed.alpha, p.light) : coloured;
  keep(6, "lit by the room's light", { colour: lit, alpha: placed.alpha, shadow: blank() });
  const shadow = step5Shadows(placed.alpha, p.W, p.H, !!p.flat, p.roomShadows, p.outline);
  let layer: Layer = { colour: lit, alpha: placed.alpha, shadow };
  keep(5, "its shadows", layer);
  if (p.order && !p.flat) {
    layer = step4Order(layer, p.order);
    if (p.othersShadows?.length) layer = { ...layer, shadow: shadeOwnGaps(layer, p.order, p.othersShadows) };
    keep(4, "kept off the pieces in front", layer);
  }
  if (p.edges) { layer = step4Edges(layer, typeof p.edges === "function" ? p.edges : undefined); keep(4, "soft edges", layer); }
  return { ...layer, stages };
}
