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
import { MATERIAL_KINDS, dyeMaterial, materialDetail, materialLook, type DetailMap, type MaterialKind } from "../library/materials";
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
/**
 * What the 3D room can tell about a piece the library picture shows, at the piece's own scale only. The library's
 * picture is not its 3D sketch (another sofa of the kind: no bolsters, other arms; a typical size stretched), so read
 * pixel by pixel the sketch's normals, materials and places drew the sketch onto the picture: its bolsters and arm
 * boxes as light and dark shapes, its faces as blocks of differently laid texture, a doubled piece (Monica's wall,
 * 15 Dec 2026). Kept: the piece's one material (what most of its picture is, upholstery first), the room light's
 * gradient across it (the normals averaged over a twelfth of the piece), and its real-world scale, the texture laid
 * flat on the picture.
 */
export function pieceScale(l: LightInput, alpha: Float32Array, W: number, H: number, picture?: Rgba): LightInput {
  let x0 = W, y0 = H, x1 = 0, y1 = 0, n = 0;
  for (let p = 0; p < alpha.length; p++) if (alpha[p] >= 0.5) { const x = p % W, y = (p - x) / W; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); n++; }
  if (!n) return l;
  const out: LightInput = { ...l };
  if (l.materials) {
    const count = new Map<number, number>();
    for (let p = 0; p < alpha.length; p++) if (alpha[p] >= 0.5) count.set(l.materials[p], (count.get(l.materials[p]) ?? 0) + 1);
    const fabric = [...count].filter(([k]) => ["velvet", "leather", "linen", "boucle", "rug"].includes(MATERIAL_KINDS[k] ?? "")).sort((a, b) => b[1] - a[1])[0];
    const kind = fabric && fabric[1] >= n * 0.25 ? fabric[0] : [...count].sort((a, b) => b[1] - a[1])[0][0];
    out.materials = new Uint8Array(alpha.length).fill(kind);
  }
  if (l.normals) {
    // averaged inside the piece over a twelfth of its size: the light's gradient across it, not the sketch's shapes.
    // With the picture, only across the picture's own faces (neighbours of about its brightness): a sideboard's lit
    // top and its front stay two faces, as the picture draws them, while a sketch's shape the picture hasn't got
    // (bolsters, other arms) shows no edge in the picture and is still averaged away
    const r = Math.max(3, Math.round(Math.max(x1 - x0, y1 - y0) / 12));
    out.normals = picture && picture.data.length === alpha.length * 4 ? facesAverage(l.normals, alpha, picture, W, H, r) : boxAverage(l.normals, alpha, W, H, r);
  }
  if (l.positions) {
    // the piece's real scale (metres a pixel, from the 3D room's places across it); the texture laid flat on it
    let s = 0, k = 0;
    for (let p = 0; p < alpha.length - 1; p++) if (alpha[p] >= 0.5 && alpha[p + 1] >= 0.5 && (p + 1) % W) {
      const d = Math.hypot(l.positions[p * 3 + 3] - l.positions[p * 3], l.positions[p * 3 + 4] - l.positions[p * 3 + 1], l.positions[p * 3 + 5] - l.positions[p * 3 + 2]);
      if (Number.isFinite(d) && d > 0 && d < 0.05) { s += d; k++; }
    }
    if (k) {
      const mpp = s / k, P = new Float32Array(alpha.length * 3).fill(NaN);
      for (let p = 0; p < alpha.length; p++) if (alpha[p] >= 0.5) { const x = p % W, y = (p - x) / W; P.set([x * mpp, (H - y) * mpp, 0], p * 3); }
      out.positions = P;
    } else out.positions = undefined;
  }
  return out;
}

/** Normals averaged inside the piece (alpha ≥ 0.5) with a box blur of radius r, twice. */
function boxAverage(normals: ArrayLike<number>, alpha: Float32Array, W: number, H: number, r: number): Float32Array {
  const N = new Float32Array(alpha.length * 3);
  const m = new Float32Array(alpha.length).map((_, p) => (alpha[p] >= 0.5 ? 1 : 0)), den = boxBlur(m, W, H, r);
  for (let c = 0; c < 3; c++) {
    const ch = new Float32Array(alpha.length).map((_, p) => (m[p] ? normals[p * 3 + c] : 0)), b = boxBlur(ch, W, H, r);
    for (let p = 0; p < alpha.length; p++) if (m[p]) N[p * 3 + c] = den[p] > 0.01 ? b[p] / den[p] : 0;
  }
  return N;
}

/**
 * Normals averaged inside the piece within radius r, each neighbour weighted by how close the picture's brightness
 * there is to this pixel's (a joint bilateral filter guided by the picture): averaged within the picture's own faces.
 * Neighbours are sampled on a grid (about 12 a side) so a large piece costs the same as a small one.
 */
export function facesAverage(normals: ArrayLike<number>, alpha: Float32Array, picture: Rgba, W: number, H: number, r: number, sigma = 14): Float32Array {
  const N = new Float32Array(alpha.length * 3), L = new Float32Array(alpha.length), d = picture.data;
  for (let p = 0; p < alpha.length; p++) L[p] = 0.299 * d[p * 4] + 0.587 * d[p * 4 + 1] + 0.114 * d[p * 4 + 2];
  const step = Math.max(1, Math.round(r / 6)), k2 = 1 / (2 * sigma * sigma);
  for (let p = 0; p < alpha.length; p++) {
    if (alpha[p] < 0.5) continue;
    const x = p % W, y = (p - x) / W;
    let sx = 0, sy = 0, sz = 0, sw = 0;
    for (let dy = -r; dy <= r; dy += step) {
      const yy = y + dy;
      if (yy < 0 || yy >= H) continue;
      for (let dx = -r; dx <= r; dx += step) {
        const xx = x + dx;
        if (xx < 0 || xx >= W) continue;
        const q = yy * W + xx;
        if (alpha[q] < 0.5) continue;
        const dl = L[q] - L[p], w = Math.exp(-dl * dl * k2);
        sx += w * normals[q * 3]; sy += w * normals[q * 3 + 1]; sz += w * normals[q * 3 + 2]; sw += w;
      }
    }
    if (sw > 0) { N[p * 3] = sx / sw; N[p * 3 + 1] = sy / sw; N[p * 3 + 2] = sz / sw; }
  }
  return N;
}

/** A box blur, radius r, twice. */
function boxBlur(m: Float32Array, W: number, H: number, r: number): Float32Array {
  let a = m;
  for (let pass = 0; pass < 2; pass++) {
    const t = new Float32Array(a.length), o = new Float32Array(a.length);
    for (let y = 0; y < H; y++) { let s = 0; for (let x = -r; x < W + r; x++) { if (x + r < W && x + r >= 0) s += a[y * W + x + r]; if (x - r - 1 >= 0 && x - r - 1 < W) s -= a[y * W + x - r - 1]; if (x >= 0 && x < W) t[y * W + x] = s / (2 * r + 1); } }
    for (let x = 0; x < W; x++) { let s = 0; for (let y = -r; y < H + r; y++) { if (y + r < H && y + r >= 0) s += t[(y + r) * W + x]; if (y - r - 1 >= 0 && y - r - 1 < H) s -= t[(y - r - 1) * W + x]; if (y >= 0 && y < H) o[y * W + x] = s / (2 * r + 1); } }
    a = o;
  }
  return a;
}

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
  // the 3D room's view of the piece at the piece's own scale (see pieceScale): never the sketch's shapes
  const light = p.light ? pieceScale(p.light, placed.alpha, p.W, p.H, placed.colour) : undefined;
  const coloured = step2Material(placed.colour, placed.alpha, p.colourTo, light?.materials);
  keep(2, "its material", { colour: coloured, alpha: placed.alpha, shadow: blank() });
  const lit = light ? step6Light(coloured, placed.alpha, light) : coloured;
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
