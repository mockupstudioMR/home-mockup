/**
 * Makes the hyper-realistic, layered picture of every wall of the room, all at once:
 * 1. the hidden 3D room draws the wall as a guide (exact size, order and placement of each piece);
 * 2. the image AI turns the guide into a photograph in the style of the person's own preview;
 * 3. for every item on the wall it makes two alternatives (a product from their shop, or their palette);
 * 4. each alternative is compared with the photograph and cut into an aligned transparent layer;
 * 5. the layers and a Generator PRO manifest are stored, and the wall's scene is saved with the journey.
 * Runs in the browser; the page has to stay open while it works.
 */
import { supabase } from "@/lib/looseDb";
import { currentSessionUserId } from "@/lib/currentSession";
import { invokeAi } from "@/lib/invokeAi";
import { getAiErrorMessage } from "@/lib/aiErrorMessage";
import { storeDesignImage } from "../services";
import type { JourneyState, Wall } from "../state";
import { buildModel, seenOn, type ShowroomModel } from "../showroom3d/model";
import { addedByEdit, blackOut, drawPro, flatIntrusion, growByColours, layerOnBlack, notPieceMask, onBlack, pasteRegion, proPiece, type ProPiece } from "./proLayers";
import { LIB_CAMERA, LIB_LIGHT, keyFor, keyOf, libraryStamp, type LibAsset, type LibKey } from "../library/pieceLibrary";
import { loadLibrary } from "../library/loadLibrary";
import { FILLS_PLACE, RECOLOURED, cleanPiece, coreBox, matteToSketch, exactBox, keepOffOthers, photoFinish, placePiece, recolour } from "../library/compose";
import { referenceBox, referenceSilhouette } from "../library/reference";
import { libraryChoices, strictViews, type LibOption } from "../library/choose";
import { pickedProducts, productPiecesFor } from "../library/productPieces";
import { LIBRARY } from "../showroom3d/library";
import { editMaskFrom, segmentPhoto } from "./segment";
import { dyeSurface, paintWall, wallMask, wallSeeds } from "./wallPaint";
import { alphaBox, altMask, keepOff, limitAlpha, centreOf, composite, cutAlt, cutLayer, driftOutside, matchTone, morph, pxBox, unionAlpha, type AltCut, type PctBox, type Rgba } from "./layers";
import { wallItems, type WallItem } from "./items";
import { layerFacts } from "./layerFacts";
import { asset } from "@/lib/asset";
import { MATERIAL_KINDS, loadDetailMaps } from "../library/materials";
import { LAYER_ALGORITHM, pieceLayer } from "./layerAlgorithm";
import { PlacementError, checkPlacement } from "./placementCheck";
import { isCustomLight, softSun } from "../showroom3d/roomLight";
import { strayThings, type Stray } from "./strays";
import { floorLineOf, moveFloorLine } from "./align";
import { doorPaintMask, openingOption } from "./openingOptions";
import { SUN_EXPOSURE, exposed, floorStyleFor, floorStyleOf, inColour, inSun, isTextureUsable, laid, lightOn, lit, seamless, tiled } from "./roomFrom3D";
import { SURFACES, loadSurfaces, pickSurface } from "../library/surfaceLibrary";
import { floorFromPattern, floorOptionFor } from "./floorOptions";
import { canvasFor, composeWall, loadRules, saveComposition, wallLength, type ItemAssets } from "./composition";

export type WallScene = {
  status: "making" | "ready" | "failed";
  /** What the scene was made from; a different key means the room changed since. */
  key: string;
  manifestUrl?: string;
  assetsUrl?: string;
  background?: string;
  layers?: { id: string; title: string; names: string[] }[];
  /** Items that got no usable alternative, by title. */
  skipped?: string[];
  error?: string;
  /** Made the simple way (cut-outs over the photo, not Generator PRO's layers on black), and why. */
  simple?: string;
  /** Built up from the empty room one piece at a time (each layer is what that piece's edit added). */
  built?: boolean;
  /** Made from the piece library (ready-made pieces, sized and recoloured). */
  library?: boolean;
  /** Which library pictures it was made from (libraryStamp): a different one now means a piece was remade or
   *  approved in Admin › Piece library since, and the wall is outdated. Walls made before 22 Dec 2026 have none. */
  libraryStamp?: string;
  /** Pieces left out of a picture made from the piece library: no approved library piece of their kind yet, or a
   *  wall item (art, curtains, mirrors) the library doesn't hold. By title. */
  leftOut?: string[];
  /** How long it took and on what (seconds; the image AI's calls; files saved). */
  timings?: WallTimings;
  /** The AI's empty room still showed something that isn't in the plan (a curtain, a painting, furniture) after a
   *  second try: it stays in the background, where it can't be swapped. Shown on the walls screen. */
  strays?: string;
  /** Library pieces shown facing front although the wall sees their side or back (that side isn't made yet), by title. */
  facingWrong?: string[];
  /** Shop products picked for a piece whose wall piece couldn't be made (the library's piece shows instead), with why. */
  productsMissing?: { name: string; reason: string; /** Trying again can't change it (withdrawn, gone, no photo). */ permanent?: boolean }[];
  /** The canvas it was drawn on (one of the stored presets) and its scale. */
  canvas?: { preset: string; width: number; height: number; pxPerCm: number };
  at: string;
};
/** A picture of the room: one per wall, and one of the whole room (free-standing pieces included). */
export type Pic = Wall | "room";
export type Progress = { wall: Pic; step: string; done: number; total: number };

export const WALLS: Wall[] = ["A", "B", "C", "D"];
export const PICTURES: Pic[] = [...WALLS, "room"];
const ALIGN_LIMIT = 14; // mean change outside the item (0–255), after matching tones, above which an alternative moved the photo
const PARALLEL = 4;
/** Raised when the way pictures are made changes, so walls made the old way are made again. */
/** The wall's default colour on the layered pictures: plain warm white, so any colour lays on it cleanly. */
export const DEFAULT_WALL = "#F4F1EC";
/** The wall item with white as its main option: the "Plain white" option becomes the room's own wall colour. */
export function whiteFirst(item: WallItem, own: string): WallItem {
  const white = item.alts.find((a) => a.paint === DEFAULT_WALL);
  const alts = item.alts.map((a) => (a === white ? { name: item.mainName, paint: own, target: `the whole wall painted ${item.mainName.toLowerCase()} in smooth flat matt paint` } : a));
  if (!white) alts.unshift({ name: item.mainName, paint: own, target: `the whole wall painted ${item.mainName.toLowerCase()} in smooth flat matt paint` });
  return { ...item, mainName: white?.name ?? "Plain white", alts };
}
const PICTURE_VERSION = 23; // 23: library pieces drawn only in their pictures' straight views (strictViews), never at an angle; 20: thin legs and rockers kept (cleanEdge); 21: camera angle per layout box; 22: every layer fix since 2 Dec (3D sketch no longer drawn onto pieces, box-like pieces fill their place, glass see-through), walls shown outdated, remade only when the person asks. Walls made after 2026-12-02 have every layer on black and the floor as its own layer; older walls keep theirs until made again

const previewImage = (s: JourneyState) => s.preview?.versions[s.preview.current]?.image;

/** A short fingerprint of everything a wall's picture is made from. */
export function wallKey(s: JourneyState, m: ShowroomModel, wall: Pic) {
  const pieces = m.pieces.filter((p) => seenOn(p, wall)).map((p) => [p.id, p.shape, p.color, Math.round(p.fromCm), Math.round(p.toCm)]);
  const parts: unknown[] = [PICTURE_VERSION, wall, previewImage(s) ?? "", m.palette.map((p) => p.hex), m.room, m.openings.filter((o) => wall === "room" || o.wall === wall), pieces, m.extras.filter((e) => wall === "room" || e.wall === wall).map((e) => [e.id, e.color]), m.surfaces];
  // the shop products picked for its pieces (only when there are any, so walls without picks keep their key)
  const seen = new Set(m.pieces.filter((p) => seenOn(p, wall)).map((p) => p.id));
  const picks = WALLS.flatMap((w) => s.walls?.[w]?.items ?? []).filter((it) => it.ref && seen.has(it.ref) && it.choice?.productId && it.choice.image).map((it) => [it.ref, it.choice!.productId, it.choice!.sizeCm?.h ?? null]);
  if (picks.length) parts.push(picks);
  // the light the person configured (step 1; only when changed, so walls made with the default keep their key)
  if (isCustomLight(m.light)) parts.push(["light", m.light]);
  const raw = JSON.stringify(parts);
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) h = Math.imul(h ^ raw.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

/* ---------- pictures in the browser ---------- */

/** A picture's pixels on a canvas (a texture for the 3D room). */
function canvasOf(px: Rgba): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = px.width; c.height = px.height;
  c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(px.data), px.width, px.height), 0, 0);
  return c;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("A picture could not be loaded."));
    img.src = src;
  });
}
async function pixels(src: string, width?: number, height?: number): Promise<Rgba> {
  const img = await loadImage(src);
  const w = width ?? img.naturalWidth, h = height ?? img.naturalHeight;
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, w, h);
  return { data: g.getImageData(0, 0, w, h).data, width: w, height: h };
}
function toBlob(px: Rgba, type: "image/webp" | "image/jpeg", crop?: { x0: number; y0: number; x1: number; y1: number }, maxSide?: number): Promise<Blob> {
  const c = document.createElement("canvas");
  c.width = px.width; c.height = px.height;
  c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(px.data), px.width, px.height), 0, 0);
  let out = c;
  if (crop) {
    const cw = crop.x1 - crop.x0, ch = crop.y1 - crop.y0, k = maxSide ? Math.min(1, maxSide / Math.max(cw, ch)) : 1;
    out = document.createElement("canvas");
    out.width = Math.max(1, Math.round(cw * k)); out.height = Math.max(1, Math.round(ch * k));
    out.getContext("2d")!.drawImage(c, crop.x0, crop.y0, cw, ch, 0, 0, out.width, out.height);
  }
  return new Promise((resolve, reject) => out.toBlob((b) => (b ? resolve(b) : reject(new Error("A layer could not be saved."))), type, 0.93));
}

/* ---------- storage ---------- */

/** How many files of a wall are saved at the same time. */
const UPLOADS = 6;
async function uploader(folderKey: string) {
  const uid = await currentSessionUserId();
  if (!uid) throw new Error("Sign in to make your room's pictures.");
  const folder = `${uid}/scenes/${folderKey}`;
  // every file once: a name used again in this folder (the cut-outs after a failed layered try, a retried step)
  // gets a number, so nothing is ever overwritten (overwriting needs an update right the bucket may not give:
  // "new row violates row-level security policy")
  const used = new Map<string, number>();
  // up to UPLOADS files at a time (a wall has about 120): the callers start them together and wait for all
  let busy = 0;
  const queue: (() => void)[] = [];
  const slot = () => (busy < UPLOADS ? (busy++, Promise.resolve()) : new Promise<void>((go) => queue.push(() => { busy++; go(); })));
  const done = () => { busy--; queue.shift()?.(); };
  const put = async (wanted: string, body: Blob, contentType: string) => {
    const n = used.get(wanted) ?? 0;
    used.set(wanted, n + 1);
    const name = n ? wanted.replace(/(\.[a-z0-9]+)?$/i, (ext) => `-${n + 1}${ext}`) : wanted;
    await slot();
    try { return await send(name, body, contentType); } finally { done(); }
  };
  const send = async (name: string, body: Blob, contentType: string) => {
    let last: unknown = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      const { error } = await supabase.storage.from("design-images").upload(`${folder}/${name}`, body, { contentType, upsert: false });
      // a retry after an upload that did land (its answer lost): the file is there already
      if (!error || (attempt > 1 && /exists|duplicate/i.test(error.message))) return supabase.storage.from("design-images").getPublicUrl(`${folder}/${name}`).data.publicUrl as string;
      last = error;
      await new Promise((r) => setTimeout(r, 700 * attempt));
    }
    throw new Error((last as { message?: string })?.message || "The pictures could not be saved.");
  };
  const assetsUrl = supabase.storage.from("design-images").getPublicUrl(`${folder}/`).data.publicUrl as string;
  return { put, assetsUrl: assetsUrl.endsWith("/") ? assetsUrl : `${assetsUrl}/` };
}

/* ---------- AI calls ---------- */

type AiBody = {
  mode: "base" | "plate" | "variation"; imageUrl: string; styleImageUrl?: string; wall?: string; style?: string;
  palette?: { name: string; hex: string; use?: string }[]; pieces?: { name: string; detail: string; box: PctBox }[];
  item?: { name: string; current: string; target: string; box: PctBox; group?: string }; productImageUrl?: string;
  moodboardDescription?: string; styleText?: string; roomType?: string;
  /** The wall is seen from slightly above, with the floor in front of it. */
  floorView?: boolean;
  /** How far the camera looks down (degrees) when the floor shows: 16 seating … 30 a dining set. */
  viewDeg?: number;
  /** The picture's size ("1792x1008"), so the picture model draws at the canvas size. */
  size?: string;
  /** For a swap: a PNG the size of the picture, see-through only where the item may change. */
  maskUrl?: string;
};
/** Set once the wall-picture function turns out not to be deployed: from then on the preview function is used. */
let wallFnMissing = false;
const NOT_THERE = /failed to send a request|not.?found|function.*(missing|does not exist)|404/i;
const STOP = /credits|blocked|sign in/i;
const pct = (b: PctBox) => `${Math.round(b[0])}% from the left, ${Math.round(b[1])}% from the top, ${Math.round(b[2])}% wide, ${Math.round(b[3])}% high`;

/** What makes the pictures read as photographs, not renders: shared by both functions' prompts. */
const REAL = "It must look like a real photograph taken by an interior photographer with a full-frame camera: soft daylight from one consistent direction, gentle falloff across the wall, real fabric weave and wood grain, slight natural imperfections. Shadows only where light really makes them: soft contact shadows under and behind each piece, no dark halos, no floating shadows, no shadow rectangles or patches. Every piece complete and whole, never cut off by the frame or by another piece; nothing partly entering at the edges. A table with its chairs is one composed set: the whole table top and legs visible, each chair complete and turned to the table, evenly spaced, styled like a magazine interior shot. No CGI look, no plastic surfaces, no text, no watermark. Painted walls are smooth, plain, flat matt paint in one even colour: no texture, plaster, limewash or sponge effect, no brush strokes, no panel or stripe.";

/** The camera angle in words: "slightly above" for seating, "above (about 30°)" for a dining set or a bed. */
const viewWords = (deg?: number) => (!deg || deg <= 18 ? "slightly above" : `above, looking down about ${Math.round(deg)}°`);

/** The same request through generate-design (the preview's function, always deployed), as a surgical edit. */
async function viaPreviewFunction(b: AiBody): Promise<string> {
  const palette = (b.palette ?? []).map((p) => `${p.name} ${p.hex}${p.use ? ` for ${p.use.toLowerCase()}` : ""}`).join(", ");
  const change = b.mode === "plate"
    ? "Remove every piece of furniture and everything standing or lying in the room (sofas, chairs, tables, cabinets, shelves, lamps, plants, cushions, rugs, decor, things on the wall). Continue the bare wall, skirting and floor where they stood, with no trace or shadow. Keep the walls, door, windows, floor, camera, light and size exactly. Painted walls are plain flat matt paint in one even colour."
    : b.mode === "base"
    ? `Render this exact ${b.wall === "room" ? "view of the whole room, from its corner at eye height," : b.floorView ? `view of the wall, straight on and from ${viewWords(b.viewDeg)} so the floor in front of it shows with the rug and every piece standing on it whole,` : "straight-on wall elevation"} as a real, photorealistic interior photograph${b.wall === "room" ? "" : ` of wall ${b.wall ?? ""}`}. Turn every simple 3D shape into the real piece it stands for, with real materials and textures, in the ${b.style ?? "chosen"} style${b.styleText ? ` (${b.styleText})` : ""}. Colours: ${palette}. Pieces, left to right: ${(b.pieces ?? []).map((p) => `${p.name} (${p.detail}) at ${pct(p.box)}`).join("; ")}. Keep every piece, door and window exactly where it is and exactly its size; keep ${b.wall === "room" ? "the same camera and view of the room" : b.floorView ? `the same view from ${viewWords(b.viewDeg)} with the floor in front` : "the straight-on view with the wall filling the frame"}. ${(b.pieces ?? []).length ? `These ${(b.pieces ?? []).length} are the ONLY pieces: count them before you finish. Add no other furniture, lamps, plants, shelves, cabinets, art, rugs or objects, not even cut off at an edge of the picture.` : "This wall is kept clear: show only the bare wall with its windows and doors, the skirting and a strip of floor, with no furniture or decor at all."} Do not copy furniture or layout from any other picture of the room. ${REAL}`
    : `Replace only the ${b.item!.current} (${pct(b.item!.box)}) with ${b.item!.target}. Same position, size and perspective; the whole new piece fits inside that area, complete, never cut off. Keep the photo's exact light, colours, brightness and grain everywhere else, with a soft natural contact shadow only where the new piece touches the floor or wall.`;
  const layer = b.mode === "base" ? undefined : b.item?.group === "walls" || b.item?.group === "floor" ? "architecture" : b.item?.group === "furniture" ? "furniture" : "decor";
  const { data, error } = await invokeAi<{ imageUrl?: string; error?: string }>("generate-design", {
    body: { stylePreference: (b.style ?? "").toLowerCase().replace(/[&\s]+/g, "-"), colorPalette: (b.palette ?? []).map((p) => p.name).join(", "), roomType: b.roomType ?? "living-room", budgetFeel: "mid", mustHaveElements: [], detectedColors: (b.palette ?? []).map((p) => p.hex), sourceImageUrl: b.imageUrl, modificationPrompt: change, ...(layer ? { refinementLayer: layer } : {}) },
    timeoutMs: 150_000,
  });
  if (data?.imageUrl) return data.imageUrl;
  throw new Error(getAiErrorMessage(error ?? data, "The picture could not be made."));
}

async function aiCall(body: AiBody): Promise<string> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (wallFnMissing) {
      try { return await viaPreviewFunction(body); } catch (e) {
        const msg = (e as Error).message;
        if (STOP.test(msg) || attempt === 3) throw e;
        await new Promise((r) => setTimeout(r, 4000 * attempt));
        continue;
      }
    }
    const { data, error } = await invokeAi<{ imageUrl?: string; error?: string; retryable?: boolean }>("generate-wall-scene", { body, timeoutMs: 150_000 });
    if (data?.imageUrl) return data.imageUrl;
    const raw = `${error?.message ?? ""} ${data?.error ?? ""}`;
    if (NOT_THERE.test(raw)) { wallFnMissing = true; attempt--; continue; }
    const msg = getAiErrorMessage(error ?? data, "The picture could not be made.");
    if (STOP.test(msg) || attempt === 3) throw new Error(msg);
    await new Promise((r) => setTimeout(r, 4000 * attempt));
  }
  throw new Error("The picture could not be made.");
}

async function inBatches<T>(jobs: (() => Promise<T>)[], n: number, onDone: () => void): Promise<PromiseSettledResult<T>[]> {
  const out: PromiseSettledResult<T>[] = new Array(jobs.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, jobs.length) }, async () => {
    while (next < jobs.length) {
      const i = next++;
      try { out[i] = { status: "fulfilled", value: await jobs[i]() }; } catch (e) { out[i] = { status: "rejected", reason: e }; }
      onDone();
    }
  }));
  return out;
}

/** How long a wall took, and on what (seconds). */
export type WallTimings = { totalS: number; aiS: number; aiCalls: number; files: number; uploadS: number };

/* ---------- one wall ---------- */

/**
 * How a wall's layers are made. "taken-apart": one photo of the furnished wall, its pieces outlined by segmentation
 * and an empty room painted in behind them. "built": the empty room first (from the 3D room with nothing in it),
 * then every piece added into it one at a time, back to front, each by a masked edit limited to that piece's 3D
 * silhouette (widened); the piece's layer is exactly what its edit added (addedByEdit), like Generator PRO's
 * per-object renders. Alternatives are the same edit with another piece, on the same picture. "library": the empty
 * room as in "built", then every piece taken from the piece library (src/journey/library: made once, approved by an
 * admin), sized and placed by its 3D box at the library's fixed camera and recoloured to the person's colours, its
 * shadow drawn from its outline; its alternatives are the library's other styles and the moodboard's other colours.
 * "library" is the default for walls: the pictures show only the library's pieces (resized and recoloured), and a
 * piece with no approved library piece of its kind is left out (listed in `leftOut`), never made by the AI.
 * The whole-room picture has no library camera, so it is still made the "taken-apart" way.
 */
export type Method = "taken-apart" | "built" | "library";
export const DEFAULT_METHOD: Method = "library";
/**
 * Walls are built only from the approved piece library (Monica, 22 Dec 2026). The other two methods draw pieces with the
 * image AI, so they stay in the code for tests only, and the whole-room picture, which can't use library pieces yet, is
 * neither made nor shown. Turn it on again when it is built from the library.
 */
export const LIBRARY_ONLY = true;
export const WHOLE_ROOM_PICTURE = false;

async function makeWall(s: JourneyState, m: ShowroomModel, wall: Pic, report: (p: Progress) => void, stopped: () => boolean, method: Method = DEFAULT_METHOD): Promise<WallScene> {
  const key = wallKey(s, m, wall);
  const { renderGuide, renderRoomGuide, floorDepthFor, pitchFor, wallViewExtent, lightOf } = await import("../showroom3d/scene");
  report({ wall, step: wall === "room" ? "Drawing your whole room" : "Drawing your wall from its outline", done: 0, total: 1 });
  // the wall on its stored canvas preset, at one scale, so every picture and layer of it shares one size
  const rules = await loadRules();
  // a wall with seating is seen from slightly above, so the floor and the rug in front of it show (and swap);
  // the whole room is seen from its corner at eye height, on a 16:9 canvas
  // each wall is seen at the angle its layout boxes need: straight on for pieces against it, from above (and
  // with floor in front) for seating, a coffee table, a bed or a dining set, so every piece shows whole
  // the piece library's pictures all use its one fixed camera (pieces made once fit every wall)
  const fromLibrary = method === "library" && wall !== "room";
  // a library wall draws every piece in one of its pictures' straight views (front, a side, its back), never at an
  // angle in between: the whole wall (outlines, order, shadows, light) is made from the room turned that way
  // (the room as planned, `planned`, still says which library pictures the wall needs: libraryStamp is compared
  // with the planned room later)
  const planned = m;
  if (fromLibrary) m = strictViews(m, wall as Wall, await loadLibrary(true));
  const floorM = wall === "room" ? 0 : fromLibrary ? Math.max(1.2, floorDepthFor(m, wall)) : floorDepthFor(m, wall);
  const pitch = wall === "room" ? 0 : fromLibrary ? (LIB_CAMERA.pitchDeg * Math.PI) / 180 : pitchFor(m, wall);
  const ext = wall === "room" ? { w: 16, h: 9 } : wallViewExtent(m.room, wall, floorM, pitch);
  const canvas = canvasFor(ext.w * 100, ext.h * 100, rules.presets);
  const guide = wall === "room" ? renderRoomGuide(m, canvas.width, canvas.height) : renderGuide(m, wall, canvas.width, canvas.height, floorM, pitch);
  const comp = composeWall(m, wall as Wall, guide.boxes, canvas, rules.specs);
  const placed = new Map(comp.items.map((it) => [it.key, it]));
  const items = wallItems(s, m, wall).filter((it) => guide.boxes[it.id]);
  const total = 2 + items.reduce((n, it) => n + it.alts.length, 0);
  let done = 0;
  const tick = (step: string) => report({ wall, step, done: Math.min(total, ++done), total });

  // the wall's own folder: the guide goes there first, with retries, and a failure says why (not signed in, or
  // the storage error itself) instead of a generic message
  const up0 = await uploader(`${key}-${wall.toLowerCase()}-${Date.now().toString(36)}`);
  // how long this wall took, and on what (kept with the wall, shown on the walls screen): the image AI, saving files
  const t = { start: performance.now(), ai: 0, aiCalls: 0, files: 0, upFirst: 0, upLast: 0 };
  const ai = async (b: AiBody) => { const a = performance.now(); try { return await aiCall(b); } finally { t.ai += performance.now() - a; t.aiCalls++; } };
  const up = { assetsUrl: up0.assetsUrl, put: async (name: string, body: Blob, type: string) => {
    const a = performance.now(); if (!t.upFirst) t.upFirst = a;
    try { return await up0.put(name, body, type); } finally { t.files++; t.upLast = Math.max(t.upLast, performance.now()); }
  } };
  const timings = (): WallTimings => ({ totalS: Math.round((performance.now() - t.start) / 1000), aiS: Math.round(t.ai / 1000), aiCalls: t.aiCalls, files: t.files, uploadS: Math.round((t.upLast - t.upFirst) / 1000) });
  let guideUrl: string;
  try {
    guideUrl = await up.put("guide.jpg", await (await fetch(guide.image)).blob(), "image/jpeg");
  } catch (e) {
    throw new Error(`Your wall's drawing could not be saved: ${(e as Error).message || "storage refused it"}. Try again in a moment.`);
  }
  const hasTable = m.pieces.some((p) => guide.boxes[p.id] && (p.category === "dining" || p.category === "desk"));
  const pieces = m.pieces.filter((p) => guide.boxes[p.id]).map((p) => ({ name: p.kept ? `${p.name} (the client's own, keep as it is)` : p.category === "rug" ? `${p.name} (lying flat on the floor${wall === "room" ? "" : " in front of the wall"})` : hasTable && (p.category === "dchair" || p.category === "chair") ? `${p.name} (at the table: the table and every chair whole, chairs tucked in)` : p.name, detail: `${p.shapeName}, ${p.fabric ?? ""} ${m.palette.find((x) => x.hex === p.color)?.name ?? p.color}`.replace(/\s+/g, " "), box: guide.boxes[p.id] }));
  // what hangs on the wall counts too (curtains, art, mirrors), so "only these" never removes them
  for (const e of m.extras) if (guide.boxes[e.id]) pieces.push({ name: e.name, detail: `${e.kind}, ${m.palette.find((x) => x.hex === e.color)?.name ?? e.color}`, box: guide.boxes[e.id] });
  if (!/^https?:/.test(guideUrl)) throw new Error("Your wall's drawing could not be saved. Try again in a moment.");
  const styleText = (s.preview?.read ?? []).filter((r) => r.key !== "lighting").map((r) => r.text).join(" ").slice(0, 600);
  const size = `${canvas.width}x${canvas.height}`;
  const viewDeg = Math.round((pitch * 180) / Math.PI);

  // A wall colour is repainted on the picture itself (no image AI), so it can never leave a band, a patch
  // or an outline: only the wall's own pixels change, keeping the photo's light.
  const isPaint = (it: WallItem, i: number) => it.id === "walls" && !!it.alts[i]?.paint;
  /** Lies flat on the floor (a rug): other pieces stand on it. */
  const isFlat = (it: WallItem) => m.pieces.find((p) => p.id === it.id)?.category === "rug" || /rug|carpet|\bmat\b/i.test(`${it.id} ${it.title}`);
  const seedsFor = (img: Rgba) => {
    const W = img.width, H = img.height;
    const wb = guide.boxes["walls"] ? pxBox(guide.boxes["walls"] as PctBox, W, H, 0) : { x0: 0, y0: 0, x1: W, y1: H };
    const avoid = Object.entries(guide.boxes).filter(([k]) => k !== "walls" && k !== "floor").map(([, b]) => pxBox(b as PctBox, W, H, 0.12));
    return wallSeeds(W, H, wb, avoid);
  };
  /** The wall ends where the floor begins: the repaint never runs past it (light wood, a jute rug or a beige
   *  skirting can share a warm wall's colour family, and the wall would leak onto them). */
  const aboveFloor = (img: Rgba) => {
    const fb = guide.boxes["floor"] ? pxBox(guide.boxes["floor"] as PctBox, img.width, img.height, 0) : null;
    const y1 = fb && fb.y0 > img.height * 0.3 ? Math.min(img.height, fb.y0 + Math.round(img.height * 0.01)) : img.height;
    return { x0: 0, y0: 0, x1: img.width, y1 };
  };
  /** Where a photo shows the wall itself, so no piece's outline or cut-out takes any of it (see proPiece). */
  const wallOf = (img: Rgba) => wallMask(img, seedsFor(img), aboveFloor(img));
  /** A cut-out without the wall's own pixels: an alternative made on a photo still carries the old wall colour
   *  round it (shelves made on the empty room bring a block of the old wall), drawn over a new one. */
  const cutOffWall = (alpha: Float32Array, img: Rgba) => {
    const wm = wallOf(img);
    const out = new Float32Array(alpha.length);
    for (let p = 0; p < alpha.length; p++) out[p] = wm[p] >= 0.5 ? 0 : alpha[p];
    return out;
  };
  /**
   * The empty room's wall, for repainting it: what the colour fill finds (wallMask), and where the empty 3D view it
   * was drawn from has the wall too, if the pixel is the wall's own colour in any light. The fill alone stops where
   * the light changes fast (a bright streak of sun, a dark corner): the new colour then covered only part of the
   * wall, in ragged patches. Not the skirting (10 cm above the floor), the door or the windows.
   */
  const roomWallOf = (img: Rgba) => {
    const f = wallOf(img);
    if (!emptyGuide) return f;
    const g = surfacesFromGuide(emptyGuide, ["walls"], img.width, img.height).walls;
    if (!g) return f;
    const fb = emptyGuide.boxes.floor, floorTop = fb ? Math.round((fb[1] / 100) * img.height) : img.height;
    return onlyWall(wallInLight(img, f, g, floorTop - Math.round(canvas.pxPerCm * 10)), g, img.width);
  };
  async function paintLayers(img: Rgba, item: WallItem, given?: Float32Array) {
    const seeds = seedsFor(img);
    const mask = given ?? wallMask(img, seeds, aboveFloor(img));
    const out: { name: string; layer: Rgba }[] = [];
    item.alts.forEach((a) => { if (a.paint) out.push({ name: a.name, layer: paintWall(img, mask, seeds, a.paint) }); });
    return out;
  }

  // the photograph of the wall: made in one go, or built up from the empty room piece by piece
  let baseData = "", background = "";
  let base: Rgba = { data: new Uint8ClampedArray(0), width: 0, height: 0 };
  let built: Built | undefined;
  const leftOut: string[] = [];
  let strays = "";
  /** Pieces shown facing front although the wall sees their side or back: that side isn't in the library yet. */
  const facingWrong: string[] = [];
  /** (declared before the pieces are made: emptyRoom sets it) The empty 3D view the empty room was made from (its surfaces' places, if outlining them on the photo fails). */
  let emptyGuide: { width: number; height: number; boxes: Record<string, [number, number, number, number]>; ids?: { data: Uint16Array; keys: string[] } } | undefined;
  /** Where each option of each item comes from (by item id, option by option), for the manifest. */
  const sources = new Map<string, string[]>();
  let productsMissing: { name: string; reason: string; permanent?: boolean }[] = [];
  let libStamp: string | undefined;
  /** (declared before the pieces are made: roomFrom3D sets it) The floor in a library style laid in the 3D room's light. */
  let floorIn: ((style: string, hex?: string, finish?: boolean) => Promise<Rgba | null>) | undefined;
  /** (set by roomFrom3D) The 3D room's light on the empty room, plain white: each piece is lit like where it stands. */
  let roomLight: Rgba | undefined;
  /** (set by roomFrom3D) The whole wall's exposure: below 1 when sun comes in (SUN_EXPOSURE), the pieces too. */
  let exposure = 1;
  /** (set by roomFrom3D) Where the sun falls on the empty room (0–1), for floor options laid later. */
  let sunRoom: Float32Array | undefined;
  /** (set by roomFrom3D) Where the sun falls on the pieces themselves (0–1), all of them in place. */
  let sunOnPieces: Float32Array | undefined;
  if (method === "built" && wall !== "room" && guide.ids) {
    built = await buildUp();
  } else if (fromLibrary) {
    built = await fromTheLibrary();
  } else {
    report({ wall, step: "Making the photograph of your wall", done, total });
    baseData = await ai({ mode: "base", size, floorView: floorM > 0, viewDeg, imageUrl: guideUrl, styleImageUrl: previewImage(s), wall, style: s.moodboard?.name, palette: m.palette, pieces, moodboardDescription: s.moodboard?.description, styleText, roomType: s.current ?? s.startRoom });
    if (stopped()) throw new Error("Stopped.");
    // the photo brought to the canvas size, so it lines up with the guide and every layer pixel for pixel
    base = await pixels(baseData, canvas.width, canvas.height);
    background = await up.put("background.jpg", await toBlob(base, "image/jpeg"), "image/jpeg").catch(() => storeDesignImage(baseData));
  }
  tick("Making the alternatives");

  type Added = { px: Rgba; piece: ProPiece };
  type Built = { plate: Rgba; plateUrl: string; mains: Map<string, Added>; pieceAlt: (item: WallItem, alt: number) => Promise<Added> };
  /** The empty room: the same view of the 3D room with nothing in it, its walls white, made a photograph. */
  /**
   * The library wall's empty room, without the image AI (roomFrom3D.ts): the empty 3D view, its wall finish, floor,
   * door and windows from the surface library laid in at the room's scale and in the 3D room's light. Anything the
   * library has no approved style of yet stays as the 3D room draws it.
   */
  async function roomFrom3D(pieceIds: string[] = []) {
    const W = canvas.width, H = canvas.height;
    report({ wall, step: "Laying your walls, floor, door and windows", done, total });
    const { renderLightPass, renderFloorOption } = await import("../showroom3d/scene");
    const eg = renderGuide({ ...m, surfaces: { ...m.surfaces, wall: DEFAULT_WALL } }, wall as Wall, W, H, floorM, pitch, true);
    emptyGuide = eg;
    let room = await pixels(eg.image, W, H);
    const pass = renderLightPass(m, wall as Wall, W, H, floorM, pitch);
    roomLight = pass;
    const lightRgba: Rgba = pass;
    const openingIds = Object.keys(eg.boxes).filter((k) => k === "doors" || k.startsWith("window-"));
    const masks = surfacesFromGuide(eg, ["walls", "floor", ...openingIds], W, H);
    const lib = await loadSurfaces();
    const texCache = new Map<string, Rgba>();
    const tex = async (url: string) => { let t = texCache.get(url); if (!t) { t = await pixels(url); texCache.set(url, t); } return t; };
    // the wall: its finish tiled at the wall's scale (seen from above, a wall is a little less high on the picture)
    // only real textures (a picture filling its square): one made as a piece on transparency is never laid
    const usable = async (a: ReturnType<typeof pickSurface>) => (a && isTextureUsable(await tex(a.pieceUrl).catch(() => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 }))) ? a : null);
    const wf = await usable(pickSurface(lib, "wall", "matt-paint"));
    if (wf && masks.walls) {
      const tile = (SURFACES.wall.find((x) => x.id === wf.style)?.tileCm ?? 150) * canvas.pxPerCm;
      // made seamless first: tiled as it is, a texture's edges show as lines across the wall every tile
      const t = tiled(seamless(await tex(wf.pieceUrl)), masks.walls, W, H, tile, tile * Math.cos(pitch));
      room = laid(room, lit(inColour(t, masks.walls, DEFAULT_WALL), lightOn(lightRgba, masks.walls), masks.walls), masks.walls);
    }
    // the floor: its texture through the wall's 3D camera, in the room's floor colour (its options keep their own)
    const floorLight = masks.floor ? lightOn(lightRgba, masks.floor) : null;
    floorIn = async (style: string, hex?: string, finish = true) => {
      const f = await usable(pickSurface(lib, "floor", style));
      if (!f || f.style !== style || !masks.floor || !floorLight) return null;
      // seamless, so the planks' texture shows no line where one picture meets the next
      const im = canvasOf(seamless(await tex(f.pieceUrl)));
      const flat = renderFloorOption(m, wall as Wall, W, H, floorM, pitch, { image: im, tileM: (SURFACES.floor.find((x) => x.id === f.style)?.tileCm ?? 150) / 100 }, "#ffffff");
      // where the AI-free floor meets the wall the render can miss a row: those pixels keep the 3D room's floor
      const on = masks.floor.map((v, p) => (v >= 0.5 && flat.data[p * 4 + 3] >= 128 ? 1 : 0));
      const coloured = hex ? inColour(flat as Rgba, on, hex) : (flat as Rgba);
      // a floor option made after the sun was laid (sunRoom) gets the same exposure and sun as the main floor
      const inLight = lit(coloured, floorLight, on);
      const inSunlight = sunRoom ? inSun(exposed(inLight, exposure), sunRoom, [on]) : inLight;
      // the main floor is finished with the whole room (finish false), an option on its own: each once
      return laid(room, finish ? photoFinish(inSunlight, on) : inSunlight, on);
    };
    const mainFloor = await floorIn(floorStyleFor(m.surfaces.floor), m.surfaces.floor, false).catch(() => null)
      ?? (pickSurface(lib, "floor") ? await floorIn(pickSurface(lib, "floor")!.style, m.surfaces.floor, false).catch(() => null) : null);
    if (mainFloor) room = mainFloor;
    // doors and windows: library pictures scaled into their boxes, painted parts in the room's door colour
    for (const id of openingIds) {
      const kind = id === "doors" ? "door" : "window";
      const a = pickSurface(lib, kind, kind === "door" ? "panel" : "casement");
      const box = eg.boxes[id];
      if (!a || !box) continue;
      const src = cleanPiece(await tex(a.pieceUrl));
      if (!src) continue;
      const placed = placePiece(src, exactBox(box as PctBox, W, H), W, H, false, undefined, false);
      // the door's own paint only (doorPaintMask): never its glass or the view through it
      const colour = kind === "door" ? recolour(placed.colour, placed.alpha, m.surfaces.door, doorPaintMask(placed.colour, placed.alpha)) : placed.colour;
      const light = lightOn(lightRgba, placed.alpha);
      for (let p = 0; p < placed.alpha.length; p++) if (placed.alpha[p] >= 0.5) { const i = p * 4; for (let c = 0; c < 3; c++) room.data[i + c] = colour.data[i + c] * light[p]; }
    }
    // sunlight through the windows and doors, where the 3D room casts it on the wall and floor (scene.ts
    // renderSunPass); each piece's shadow inside that patch goes into its own shadow image, so it goes with the piece
    const { renderSunPass, blurBox, lightOf: lightOf3 } = await import("../showroom3d/scene");
    const sun0 = (() => { try { return renderSunPass(m, wall as Wall, W, H, floorM, pitch, pieceIds); } catch { return null; } })();
    // as the chosen light shows it: soft window light (the default) a gentle glow with a soft edge, a sunny day the
    // full patch; on pieces softer and weaker still (it is cast on the 3D stand-ins, not on the real pieces)
    const L1 = lightOf3(m);
    const shadeBy = (v: Uint8Array) => { const f = new Float32Array(v.length); for (let q = 0; q < v.length; q++) f[q] = 1 - v[q] / 255; const s2 = softSun(f, W, H, L1, false, blurBox); return Uint8Array.from(s2, (x) => Math.round(255 * (1 - x))); };
    const sun = sun0 && { ...sun0, room: softSun(sun0.room, W, H, L1, false, blurBox), onPieces: softSun(sun0.onPieces, W, H, L1, true, blurBox), pieces: new Map([...sun0.pieces].map(([id, v]) => [id, shadeBy(v)] as const)) };
    // a room with sun in it is exposed for the sun, like a photograph: everything a little darker (the pieces too,
    // see lightAt), so a sunlit white wall still shows its patch instead of clipping to white
    if (sun && sun.room.some((v) => v > 0.1)) { exposure = 1 - (1 - SUN_EXPOSURE) * L1.sun; room = exposed(room, exposure); room = inSun(room, sun.room, [masks.walls, masks.floor]); sunRoom = sun.room; sunOnPieces = sun.onPieces; }
    // the look of a photograph (pointwise: the layers drawn over it get the same, compose.ts photoFinish)
    room = photoFinish(room);
    const plate = room;
    const plateUrl = await up.put("room.jpg", await toBlob(plate, "image/jpeg"), "image/jpeg");
    return { plate, plateUrl, sunShadows: sun?.pieces };
  }
  async function emptyRoom() {
    const W = canvas.width, H = canvas.height;
    report({ wall, step: "Making your empty room", done, total });
    const eg = renderGuide({ ...m, surfaces: { ...m.surfaces, wall: DEFAULT_WALL } }, wall as Wall, W, H, floorM, pitch, true);
    emptyGuide = eg;
    const egUrl = await up.put("guide-empty.jpg", await (await fetch(eg.image)).blob(), "image/jpeg");
    // no preview picture: the AI copied its curtains, art and furniture into the empty room, where they can't be
    // swapped. The style comes from its words and the palette only
    const floorTop = eg.boxes.floor ? Math.round((eg.boxes.floor[1] / 100) * H) : H;
    // lined up with the 3D view (align.ts): the wall's foot where the 3D room has it, so every piece placed by the
    // 3D room stands on the floor instead of floating above it or sinking into it. Not where a door or window meets it
    const opening = (x: number) => { if (!eg.ids) return false; const v = eg.ids.data[Math.max(0, Math.round(((floorTop - 6) * eg.height) / H)) * eg.width + Math.round((x * eg.width) / W)]; const k = v ? eg.ids.keys[v - 1] ?? "" : ""; return k === "doors" || k.startsWith("window-"); };
    const lineUp = (img: Rgba) => {
      if (floorTop >= H) return img;
      const line = floorLineOf(img, floorTop, 0.15, opening);
      return line !== null && Math.abs(line - floorTop) > Math.max(2, H * 0.004) ? moveFloorLine(img, line, floorTop) : img;
    };
    const make = async () => lineUp(await pixels(await ai({ mode: "base", size, floorView: floorM > 0, viewDeg, imageUrl: egUrl, wall, style: s.moodboard?.name, palette: m.palette, pieces: [], moodboardDescription: s.moodboard?.description, styleText, roomType: s.current ?? s.startRoom }), W, H));
    // checked for anything that isn't the bare room (strays.ts); tried once more if so, the cleaner one kept
    const strayIn = (img: Rgba) => (eg.ids ? strayThings(img, { ...eg.ids, width: eg.width, height: eg.height }, floorTop) : []);
    let plate = await make();
    if (stopped()) throw new Error("Stopped.");
    let found = strayIn(plate);
    if (found.length) {
      report({ wall, step: "Making your empty room again (it showed things that aren't in your plan)", done, total });
      const again = await make().catch(() => null);
      if (stopped()) throw new Error("Stopped.");
      const found2 = again ? strayIn(again) : found;
      const area = (f: Stray[]) => f.reduce((t, x) => t + x.share, 0);
      if (again && area(found2) < area(found)) { plate = again; found = found2; }
    }
    if (found.length) strays = `the empty room still shows ${found.length === 1 ? "something" : `${found.length} things`} not in your plan (${found.map((f) => `on the ${f.on}`).join(", ")}); make the wall again to try once more`;
    const plateUrl = await up.put("room.jpg", await toBlob(plate, "image/jpeg"), "image/jpeg");
    return { plate, plateUrl };
  }

  /** The "library" method (see Method): the empty room, then every piece from the piece library, no AI per piece. */
  async function fromTheLibrary(): Promise<Built> {
    const W = canvas.width, H = canvas.height;
    const lib = await loadLibrary();
    libStamp = libraryStamp(planned, wall as Wall, (p) => seenOn(p, wall), lib);
    // only the library's pieces, resized and recoloured: a kind with no approved piece yet, and what hangs on the
    // wall, is left out (libraryChoices), never made by the AI
    const pieceModels = new Map(m.pieces.map((p) => [p.id, p]));
    // the real products picked in step 5: their pieces, made once from the products' photos where missing
    const products = await productPiecesFor(
      pickedProducts(items),
      (id) => { const p = pieceModels.get(id); return p ? keyFor(p, wall as Wall) : null; },
      (id) => pieceModels.get(id),
      (name) => report({ wall, step: `Making ${name} as a wall piece (once)`, done, total }),
    );
    productsMissing = products.failed;
    if (stopped()) throw new Error("Stopped.");
    const picked = libraryChoices(items, m, wall as Wall, lib, products.pieces), choice = picked.choice;
    leftOut.push(...picked.leftOut);
    facingWrong.push(...picked.facingWrong);
    const order = items.filter((it) => choice.has(it.id)).sort((a, b) => (placed.get(a.id)?.zOrder ?? 10) - (placed.get(b.id)?.zOrder ?? 10));
    // the empty room drawn by the 3D room with the surface library's layers: no AI picture
    const { plate, plateUrl, sunShadows } = await roomFrom3D(order.filter((it) => pieceModels.get(it.id)?.category !== "rug").map((it) => it.id));
    // every piece's real shadow on the room, from the 3D room's lights (one small render a piece)
    const { renderPieceShadows } = await import("../showroom3d/scene");
    const shadows3d = renderPieceShadows(m, wall as Wall, W, H, floorM, pitch, order.filter((it) => pieceModels.get(it.id)?.category !== "rug").map((it) => it.id));
    // how bright the 3D room's light is where a piece stands, against the room's middle light (0.85–1.1)
    const lightMid = (() => { if (!roomLight) return 0; const ls: number[] = []; for (let p = 0; p < W * H; p += 17) { const i = p * 4; ls.push(roomLight.data[i] * 0.299 + roomLight.data[i + 1] * 0.587 + roomLight.data[i + 2] * 0.114); } ls.sort((a, b) => a - b); return ls[ls.length >> 1] ?? 0; })();
    const lightAt = (alpha: Float32Array) => {
      if (!roomLight || !lightMid) return exposure;
      let sum = 0, n = 0;
      for (let p = 0; p < alpha.length; p += 7) if (alpha[p] >= 0.5) { const i = p * 4; sum += roomLight.data[i] * 0.299 + roomLight.data[i + 1] * 0.587 + roomLight.data[i + 2] * 0.114; n++; }
      return (n ? Math.min(1.1, Math.max(0.85, sum / n / lightMid)) : 1) * exposure;
    };
    const piecePx = new Map<string, Rgba>();
    // the row where the wall meets the floor, for the placement check
    const floorBox = guide.boxes.floor as PctBox | undefined, floorTop = floorBox ? Math.round((floorBox[1] / 100) * H) : 0;
    // the materials' real textures (public/materials, CC0 scans), laid on each piece at their real size (step 6)
    const detailMaps = await loadDetailMaps((f) => asset(`/${f}`)).catch(() => undefined);
    const isStanding = (id: string) => pieceModels.get(id)?.category !== undefined && pieceModels.get(id)!.category !== "rug";
    const make = async (it: WallItem, o: LibOption): Promise<ProPiece> => {
      // a shop product's piece is the product itself: placed and shadowed the same way, never recoloured
      const url = o.product ? o.product.pieceUrl : lib.get(keyOf(o.key))!.pieceUrl;
      // cleaned first (see cleanPiece): only what stands where its sketch has the piece, no backdrop, floor or
      // shadow pool the AI left round it. A product's sketch was drawn at the room piece's size
      let src = piecePx.get(url);
      if (!src) {
        const pm = pieceModels.get(it.id);
        const expect = await referenceBox(o.key, o.product && pm ? { w: pm.w, d: pm.d, h: pm.h } : undefined);
        // cut out against the sketch it was made from first (no studio floor, haze or shadow pool round it), then cleaned
        const sil = await referenceSilhouette(o.key, o.product && pm ? { w: pm.w, d: pm.d, h: pm.h } : undefined);
        const raw = await pixels(url);
        const clean = cleanPiece(sil ? matteToSketch(raw, sil) : raw, expect);
        if (!clean) throw new Error(`${it.title}: its library picture has no piece in it (remake it in Admin › Piece library)`);
        src = clean;
        piecePx.set(url, src);
      }
      // the layer algorithm (layerAlgorithm.ts), steps 2, 4, 5 and 6 for this piece: placed on its own outline box
      // (its 3D box is larger for a rounded piece), lined up with its whole 3D outline (4); only upholstery and rugs
      // take the person's colours, a table's stone or wood top stays itself (2); its studio light (upper left; upper
      // right when mirrored) swapped for the room's own surface by surface, the light where it stands, the sun, the
      // photo's look (6); its contact shadow and the 3D room's real shadow of it (5); off the pieces in front of it, as
      // the 3D room shows them, and soft edges against the room, never against another piece (4)
      const target = exactBox((guide.outlines?.[it.id] ?? guide.boxes[it.id]) as PctBox, W, H);
      const p = pieceModels.get(it.id)!;
      const flat = p.category === "rug";
      const gi = guide.ids;
      const outline = guide.alone?.[it.id];
      // where the front-most surface is glass: a piece behind a glass table shows through it, never cut away
      const glassAt = MATERIAL_KINDS.indexOf("glass");
      const seeThrough = guide.materials ? Uint8Array.from(guide.materials, (v) => (v === glassAt ? 1 : 0)) : undefined;
      const { alpha, colour, shadow, placed: whole } = pieceLayer({
        src, target, W, H, flip: !!o.flip, outline, flat, fill: FILLS_PLACE.has(p.category),
        colourTo: o.product || !RECOLOURED.has(p.category) ? null : o.colour,
        light: { normals: guide.normals, light: guide.light, tint: guide.lightTint, materials: guide.materials, positions: guide.positions, detail: detailMaps, floor: [1, 3, 5].map((i) => parseInt(m.surfaces.floor.slice(i, i + 2), 16)) as [number, number, number], studio: o.flip ? [-LIB_LIGHT[0], LIB_LIGHT[1], LIB_LIGHT[2]] : LIB_LIGHT, level: (a) => lightAt(a) * (guide.lightLevel ?? 1), sun: flat ? sunRoom ?? undefined : sunOnPieces ?? undefined, flat, finish: true },
        roomShadows: [shadows3d.get(it.id), sunShadows?.get(it.id)],
        othersShadows: [...shadows3d.entries(), ...(sunShadows ? [...sunShadows.entries()] : [])].filter(([id]) => id !== it.id).map(([, v]) => v),
        order: gi && !flat ? { ids: gi, id: it.id, isStanding, own: outline, seeThrough } : undefined,
        edges: gi ? (q) => { const k = gi.data[q]; return !!k && gi.keys[k - 1] !== it.id && isStanding(gi.keys[k - 1]); } : true,
      });
      // an approved piece can still be spoiled by where and how it is placed: checked before the pieces in front hide it
      const core = coreBox(src);
      const { faults } = core ? checkPlacement({ placed: whole, visible: alpha, shadow, target, outline, src: core, W, H, floorTop, flat }) : { faults: [] };
      if (faults.length) throw new PlacementError([{ title: it.title, faults }]);
      let n = 0, x0 = W, y0 = H, x1 = 0, y1 = 0, black = 0;
      for (let q = 0; q < alpha.length; q++) if (alpha[q]) {
        n++; const x = q % W, y = (q - x) / W; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1);
        if (Math.max(colour.data[q * 4], colour.data[q * 4 + 1], colour.data[q * 4 + 2]) <= 10) black++;
      }
      // a piece that would show as nothing, or as a flat black block (its picture is black where it should be the
      // piece: a backdrop that isn't see-through, a failed picture), is not drawn: it is left out and listed
      if (!n) throw new Error(`${it.title}: nothing of it is left to draw`);
      if (black > n * 0.6) throw new Error(`${it.title}: its picture comes out as a black block (remake it in Admin › Piece library)`);
      return { alpha, colour, shadow, box: { x0, y0, x1, y1 }, cover: 1, clipped: false, soft: true };
    };
    // where every option of every piece comes from, kept in the wall's manifest (shown step by step on the walls screen)
    const sourceOf = (o: LibOption) => (o.product ? `shop product ${o.product.productId}: its own piece, not recoloured` : `piece library ${keyOf(o.key)}${o.flip ? " mirrored" : ""}, recoloured ${o.colour}`);
    for (const [id, opts] of choice) sources.set(id, opts.map(sourceOf));
    const mains = new Map<string, Added>();
    const misplaced: PlacementError["list"] = [];
    let photo = plate;
    for (const [k, it] of order.entries()) {
      report({ wall, step: `Placing ${it.title.toLowerCase()} (${k + 1} of ${order.length})`, done, total });
      let piece: ProPiece;
      try { piece = await make(it, choice.get(it.id)![0]); } catch (e) {
        if (stopped()) throw e;
        // a piece that doesn't sit right stops the wall: all of them are named together, below
        if (e instanceof PlacementError) { misplaced.push(...e.list); continue; }
        // left out (listed under the wall) rather than drawn broken or failing the whole wall
        leftOut.push(`${it.title} (${(e as Error).message.replace(`${it.title}: `, "")})`);
        const i = items.indexOf(it);
        if (i >= 0) items.splice(i, 1);
        continue;
      }
      photo = drawPro(photo, piece);
      mains.set(it.id, { px: photo, piece });
    }
    if (misplaced.length) throw new PlacementError(misplaced);
    base = photo;
    background = await up.put("background.jpg", await toBlob(base, "image/jpeg"), "image/jpeg");
    baseData = background;
    const pieceAlt = async (it: WallItem, alt: number): Promise<Added> => {
      const o = choice.get(it.id)?.[alt + 1];
      if (!o) throw new Error(`${it.title} has no such option.`);
      const piece = await make(it, o);
      return { px: drawPro(plate, piece), piece };
    };
    return { plate, plateUrl, mains, pieceAlt };
  }

  /** The "built" method (see Method): the empty room, then every piece added into it, back to front. */
  async function buildUp(): Promise<Built> {
    const W = canvas.width, H = canvas.height, ids = guide.ids!;
    const full = { x0: 0, y0: 0, x1: W, y1: H };
    const pieceIds = new Set([...m.pieces.map((p) => p.id), ...m.extras.map((e) => e.id)]);
    const order = items.filter((it) => pieceIds.has(it.id)).sort((a, b) => (placed.get(a.id)?.zOrder ?? 10) - (placed.get(b.id)?.zOrder ?? 10));
    // 1. the empty room: the same view of the 3D room with nothing in it, its walls white
    const { plate, plateUrl } = await emptyRoom();

    // 2. every piece, back to front: an edit limited to its 3D silhouette (widened), its layer what the edit added
    const grow = Math.max(4, Math.round(W * 0.02));
    const silhouette = (id: string) => {
      const k = ids.keys.indexOf(id) + 1, out = new Float32Array(W * H);
      let n = 0;
      if (k) for (let p = 0; p < out.length; p++) if (ids.data[p] === k) { out[p] = 1; n++; }
      // a rug seen edge-on, or a piece the outline pass missed: its box
      if (n < 30) { const b = pxBox(guide.boxes[id] as PctBox, W, H, 0); for (let y = b.y0; y < b.y1; y++) for (let x = b.x0; x < b.x1; x++) out[y * W + x] = 1; }
      return out;
    };
    const describe = (id: string) => {
      const p = m.pieces.find((x) => x.id === id), e = m.extras.find((x) => x.id === id);
      const colour = (hex: string) => m.palette.find((x) => x.hex === hex)?.name ?? hex;
      return p ? `${p.name}: ${p.shapeName}, ${p.fabric ?? ""} ${colour(p.color)}`.replace(/\s+/g, " ") : e ? `${e.name} (${e.kind}, ${colour(e.color)})` : id;
    };
    const onWallItem = (id: string) => m.extras.some((e) => e.id === id);
    const standingPiece = (id: string) => m.pieces.some((p) => p.id === id && p.category !== "rug");
    const edit = async (before: Rgba, beforeUrl: string, item: WallItem, sil: Float32Array, region: Float32Array, target: string, productImageUrl?: string): Promise<Added> => {
      const box = guide.boxes[item.id] as PctBox;
      const area = pxBox(box, W, H, (placed.get(item.id)?.cutPadding ?? 0.28) + 0.4), core = pxBox(box, W, H, 0.03);
      const where = isFlat(item) ? "lying flat on the floor" : onWallItem(item.id) ? "hanging on the wall" : "standing on the floor";
      const req: AiBody = {
        mode: "variation", size, maskUrl: editMaskFrom([sil], W, H, grow), imageUrl: beforeUrl,
        item: { name: item.title, current: isFlat(item) ? `bare floor where the ${item.title.toLowerCase()} goes` : `empty ${onWallItem(item.id) ? "wall" : "floor and wall"} where the ${item.title.toLowerCase()} goes`, target: `${target}, ${where}, whole and complete inside that area, in the photo's perspective and light, with a soft natural contact shadow`, box, group: item.group },
        productImageUrl, style: s.moodboard?.name, palette: m.palette, roomType: s.current ?? s.startRoom,
      };
      for (let tries = 1; tries <= 2; tries++) {
        if (stopped()) throw new Error("Stopped.");
        const raw = await pixels(await ai(req), W, H);
        // only the region comes from the edit: whatever else the AI redrew stays as it was
        const px = pasteRegion(before, matchTone(before, raw, pxBox(box, W, H, 0.6)), region);
        const piece = proPiece(px, before, addedByEdit(before, px, region, area), core, area);
        // off the pieces in front of it, as the 3D room shows them (like the library's pieces): the edit drew it
        // whole in its widened region, so it reached under the pieces added after it, and its shadow onto them
        if (piece.cover >= 0.05) return { px, piece: standingPiece(item.id) ? { ...piece, ...keepOffOthers(piece, ids, item.id, standingPiece, guide.alone?.[item.id]) } : piece };
      }
      throw new Error(`${item.title} couldn't be added to the empty room`);
    };
    const mains = new Map<string, Added>();
    const steps = new Map<string, { img: Rgba; url: string; sil: Float32Array; region: Float32Array }>();
    let photo = plate, photoUrl = plateUrl;
    for (const [k, item] of order.entries()) {
      report({ wall, step: `Adding ${item.title.toLowerCase()} (${k + 1} of ${order.length})`, done, total });
      const sil = silhouette(item.id), region = morph(sil, W, full, grow, true);
      const made = await edit(photo, photoUrl, item, sil, region, describe(item.id));
      steps.set(item.id, { img: photo, url: photoUrl, sil, region });
      mains.set(item.id, made);
      photo = made.px;
      photoUrl = await up.put(`step-${k + 1}.jpg`, await toBlob(photo, "image/jpeg"), "image/jpeg");
    }
    base = photo;
    background = photoUrl;
    baseData = photoUrl;
    await up.put("background.jpg", await toBlob(base, "image/jpeg"), "image/jpeg").catch(() => undefined);
    // an alternative: the same edit on the same picture (the pieces behind it in, the ones in front not yet)
    const pieceAlt = async (item: WallItem, alt: number): Promise<Added> => {
      const st = steps.get(item.id), main = mains.get(item.id), a = item.alts[alt];
      if (!st || !main) throw new Error(`${item.title} isn't in the picture.`);
      const box = guide.boxes[item.id] as PctBox;
      if (isFlat(item) && a.paint) {
        // a rug in another colour: the same rug dyed, so it covers exactly the same floor
        const px = dyeSurface(main.px, main.piece.alpha, a.paint);
        return { px, piece: proPiece(px, st.img, main.piece.alpha, pxBox(box, W, H, 0.03), pxBox(box, W, H, (placed.get(item.id)?.cutPadding ?? 0.28) + 0.4)) };
      }
      return edit(st.img, st.url, item, st.sil, st.region, a.target, a.productImageUrl);
    };
    return { plate, plateUrl, mains, pieceAlt };
  }

  // The Generator PRO way: an empty room underneath, and every piece as its own see-through image with its cast
  // shadow (multiply) over it, so nothing of the wall or floor travels with a piece. Every outline comes from
  // segmentation of the photo itself, never from the 3D guide (the AI photo doesn't match it pixel for pixel).
  // Falls back to the earlier cut-outs if the empty room or the outlines can't be made.
  // why the layered way didn't work, kept with the wall (shown on the walls screen and in its download)
  let simple = "";
  try {
    const pro = await makeProLayers();
    if (pro) return pro;
  } catch (e) {
    if (stopped() || STOP.test((e as Error).message)) throw e;
    // a library wall never falls back to the cut-outs: they make every option with the image AI (about 15 billed
    // pictures a wall) from a picture that isn't a photo. It fails with the real reason instead
    if (fromLibrary) throw new Error(`The library layers failed: ${(e as Error).message || "unknown error"}`);
    console.warn("[wall pictures] PRO layers failed, using cut-outs", e);
    simple = `the layered way failed: ${(e as Error).message || "unknown error"}`;
  }
  if (fromLibrary && simple) throw new Error(`The library layers couldn't be made: ${simple}`);

  async function makeProLayers(): Promise<WallScene | null> {
    const giveUp = (why: string) => { simple = why; return null; };
    const W = canvas.width, H = canvas.height;
    const photoUrl = /^https:/.test(background) ? background : baseData;
    const SURFACE = (id: string) => id === "walls" || id === "floor" || id === "doors" || id.startsWith("window-");
    const pieceIds = new Set([...m.pieces.map((p) => p.id), ...m.extras.map((e) => e.id)]);
    const pieceItems = items.filter((it) => pieceIds.has(it.id));

    // 1. the pieces' outlines on the photo (a wall kept clear has none: its photo is already the empty room)
    // (built up: every piece's outline is what its own edit added, so nothing to outline here)
    if (pieceItems.length && !built) report({ wall, step: "Outlining every piece", done, total });
    const baseMasks: Record<string, Float32Array> = pieceItems.length && !built ? await segmentPhoto(photoUrl, pieceItems.map((it) => ({ key: it.id, name: it.current })), W, H) : {};
    // the background is the empty room, so a piece without an outline would leave a gap: use the cut-outs then
    const unOutlined = built ? [] : pieceItems.filter((it) => !baseMasks[it.id]).map((it) => it.title);
    if (unOutlined.length) return giveUp(`these couldn't be outlined on the photo: ${unOutlined.join(", ")}`);
    /** Where the other pieces are on the photo, so they are never taken for this piece's shadow. */
    let baseWall: Float32Array | undefined;
    // the floor and rugs (lying flat): a standing piece's outline never takes them, so a new floor or rug shows
    // between a table's legs and under a chair instead of the old one
    const flatIds = new Set(pieceItems.filter((it) => isFlat(it)).map((it) => it.id));
    const floorTop = aboveFloor(base).y1 - Math.round(H * 0.01);
    // a rug's outline from segmentation misses bits of it (round a table's base, its edges): extended by the
    // rug's own colours into every connected pixel of it that no standing piece covers
    {
      const standingAll = new Uint8Array(W * H);
      for (const [k, mk] of Object.entries(baseMasks)) if (!flatIds.has(k)) for (let p = 0; p < standingAll.length; p++) if (mk[p] >= 0.6) standingAll[p] = 1;
      for (const fid of flatIds) {
        const bm = baseMasks[fid];
        if (!bm) continue;
        if (!guide.boxes[fid]) continue;
        const rb = pxBox(guide.boxes[fid] as PctBox, W, H, 0.5);
        const more = growByColours(base, (p) => bm[p] >= 0.5 && !standingAll[p], (p) => bm[p] < 0.5 && Math.floor(p / W) >= floorTop - Math.round(H * 0.02), rb, rb.y0);
        const ext = new Float32Array(bm);
        for (let p = 0; p < ext.length; p++) if (more[p]) ext[p] = 1;
        baseMasks[fid] = ext;
      }
    }
    const surfaceFor = (id: string) => {
      const sm = new Float32Array(W * H);
      for (let p = floorTop * W; p < sm.length; p++) sm[p] = 1;
      for (const fid of flatIds) if (fid !== id && baseMasks[fid]) { const mk = baseMasks[fid]; for (let p = 0; p < sm.length; p++) if (mk[p] >= 0.5) sm[p] = 1; }
      return sm;
    };
    const standingOthers = (id: string) => {
      const o = new Float32Array(W * H);
      for (const [k, mk] of Object.entries(baseMasks)) if (k !== id && !flatIds.has(k)) for (let p = 0; p < o.length; p++) if (mk[p] > o[p]) o[p] = mk[p];
      return o;
    };
    /** Every outlined piece, a little wider: wall away from all of them is used to match the empty room's light. */
    const anyPiece = new Uint8Array(W * H);
    for (const mk of Object.values(baseMasks)) for (let p = 0; p < anyPiece.length; p++) if (mk[p] >= 0.3) anyPiece[p] = 1;
    /** What must not be drawn with a piece (the wall, and floor or rugs seen inside it): see notPieceMask. */
    const notPiece = (img: Rgba, mk: Float32Array, id: string, area: { x0: number; y0: number; x1: number; y1: number }, wall: Float32Array) =>
      notPieceMask(img, plate, mk, area, wall, { flat: flatIds.has(id), surface: surfaceFor(id), standingOthers: standingOthers(id), anyPiece });
    const othersOf = (id: string) => {
      const o = new Float32Array(W * H);
      for (const [k, mk] of Object.entries(baseMasks)) if (k !== id) for (let p = 0; p < o.length; p++) if (mk[p] > o[p]) o[p] = mk[p];
      return o;
    };
    if (stopped()) throw new Error("Stopped.");

    // 2. the empty room: everything outlined (a little wider) is taken out
    let plate = built?.plate ?? base, plateUrl = built?.plateUrl ?? photoUrl;
    if (pieceItems.length && !built) {
      report({ wall, step: "Clearing the room for the layers", done, total });
      const plateData = await ai({ mode: "plate", size, maskUrl: editMaskFrom(Object.values(baseMasks), W, H, Math.round(W * 0.02)), imageUrl: photoUrl, wall, style: s.moodboard?.name, palette: m.palette, roomType: s.current ?? s.startRoom });
      if (stopped()) throw new Error("Stopped.");
      plate = await pixels(plateData, W, H);
      // the empty room must be the same photo with the pieces taken out: if the rest moved, don't build on it
      const pieceArea = Object.entries(guide.boxes).filter(([k]) => pieceIds.has(k)).map(([, b]) => pxBox(b as PctBox, W, H, 0.35))
        .reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }), { x0: W, y0: H, x1: 0, y1: 0 });
      if (driftOutside(base, plate, pieceArea) > ALIGN_LIMIT * 1.5) return giveUp("the empty room came back shifted from the photo");
      plateUrl = await up.put("room.jpg", await toBlob(plate, "image/jpeg"), "image/jpeg");
    }
    const surfaces = items.filter((it) => SURFACE(it.id));
    // library walls: the empty room is lined up with the empty 3D view (align.ts), so the wall, floor, door and
    // windows are where that view has them: no outlining call (one AI request less, and the one that failed most)
    const plateMasks: Record<string, Float32Array> = !surfaces.length ? {} : fromLibrary && emptyGuide ? surfacesFromGuide(emptyGuide, surfaces.map((it) => it.id), W, H) : await segmentPhoto(plateUrl, surfaces.map((it) => ({ key: it.id, name: it.id === "walls" ? "the painted wall surface, all of it up to the ceiling (not the door, windows, skirting or floor)" : it.id === "floor" ? "the floor" : it.current })), W, H)
        .catch((e) => {
          // the empty room is drawn from the empty 3D view: when outlining its surfaces fails (the outlining service
          // answered something unreadable, or timed out), their places come from that view instead of giving up the
          // whole wall to the simple cut-outs. Only where it was drawn from one (library and built walls)
          if (!emptyGuide) throw e;
          console.warn("[wall pictures] surfaces outlined from the 3D view:", (e as Error).message);
          return surfacesFromGuide(emptyGuide, surfaces.map((it) => it.id), W, H);
        });
    // a surface the outlining missed takes its place from the 3D view too
    if (emptyGuide) { const g = surfacesFromGuide(emptyGuide, surfaces.map((it) => it.id), W, H); for (const it of surfaces) if (!plateMasks[it.id] && g[it.id]) plateMasks[it.id] = g[it.id]; }
    const blank = await up.put("none.webp", await toBlob({ data: new Uint8ClampedArray(4), width: 1, height: 1 }, "image/webp"), "image/webp");
    // Generator PRO's format for every layer: the item carved out on black (lighten) with its shadow image (black on
    // the item, multiply). The background is the empty room with the floor black: the floor is a layer of its own
    const white = await up.put("clear-shadow.webp", await toBlob({ data: new Uint8ClampedArray([255, 255, 255, 255]), width: 1, height: 1 }, "image/webp"), "image/webp");
    const floorMask = items.some((it) => it.id === "floor") ? plateMasks["floor"] : undefined;
    // the wall is white by default (repainted on the empty room, keeping its light), so every colour is laid on a
    // plain white wall; the room's own colour becomes one of the wall's options. The pieces are still cut against
    // the empty room as photographed (`plate`), which matches the photo they come from
    const wallItem = items.find((it) => it.id === "walls" && it.alts.some((a) => a.paint));
    const room = wallItem ? composite(plate, paintWall(plate, roomWallOf(plate), seedsFor(plate), DEFAULT_WALL)) : plate;
    const emptyUrl = floorMask || wallItem ? await up.put("empty-room.jpg", await toBlob(floorMask ? blackOut(room, floorMask) : room, "image/jpeg"), "image/jpeg") : plateUrl;
    /** One option of a surface (wall, floor, door, window, wall decor) uploaded in PRO's format: [colour, shadow]. */
    const putOnBlack = async (file: string, v: { colour: Rgba; shadow: Rgba }) => Promise.all([
      // JPEG: these layers are opaque (the item on black, its shadow image black / grey / white), and a full-size
      // JPEG encodes some 10× faster than WebP in the browser (about 50 ms instead of 600 ms)
      toBlob(v.colour, "image/jpeg").then((b) => up.put(`${file}.jpg`, b, "image/jpeg")),
      toBlob(v.shadow, "image/jpeg").then((b) => up.put(`${file}-shadow.jpg`, b, "image/jpeg")),
    ] as const);

    // 3. the alternatives: a piece is changed in the photo, a wall, floor, door or window in the empty room
    type Kind = "piece" | "surface" | "free";
    const kindOf = (it: WallItem): Kind => (pieceIds.has(it.id) ? "piece" : SURFACE(it.id) && plateMasks[it.id] ? "surface" : "free");
    type Made = { px: Rgba; piece?: ProPiece; alpha?: Float32Array };
    const proJobs = items.flatMap((item) => item.alts.map((_, alt) => ({ item, alt }))).filter((j) => !isPaint(j.item, j.alt));
    const made = await inBatches(proJobs.map((j) => async (): Promise<Made> => {
      if (stopped()) throw new Error("Stopped.");
      const kind = kindOf(j.item), box = guide.boxes[j.item.id] as PctBox, a = j.item.alts[j.alt], grow = placed.get(j.item.id)?.cutPadding ?? 0.28;
      if (built && kind === "piece") return built.pieceAlt(j.item, j.alt);
      // library walls: a floor option is drawn by the 3D room in its pattern and colour and laid in the empty room's
      // own light (floorOptions.ts), never made by the image AI
      if (fromLibrary && j.item.id === "floor" && plateMasks.floor) {
        // the surface library's floor of that name, laid like the main one; else the app's own drawn pattern
        const libStyle = floorStyleOf(a.name), fromLib = libStyle && floorIn ? await floorIn(libStyle) : null;
        if (fromLib) return { px: fromLib };
        const opt = floorOptionFor(a.name, m.surfaces.floor);
        if (!opt) throw new Error(`${a.name}: no such floor in the 3D room`);
        const { renderFloorOption } = await import("../showroom3d/scene");
        const pattern = renderFloorOption(m, wall as Wall, W, H, floorM, pitch, opt.pattern, opt.hex);
        return { px: photoFinish(floorFromPattern(plate, plateMasks.floor, pattern, m.surfaces.floor, opt.hex), plateMasks.floor) };
      }
      // library walls: a door or window option is the door, or the window's frames, recoloured (openingOptions.ts)
      if (fromLibrary && (j.item.id === "doors" || j.item.id.startsWith("window-")) && plateMasks[j.item.id]) {
        const px = openingOption(plate, plateMasks[j.item.id], j.item.id, a, m.surfaces.wood);
        if (!px) throw new Error(`${a.name}: no colour to recolour it to`);
        return { px };
      }
      const onPlate = kind !== "piece";
      const area = pxBox(box, W, H, grow);
      // a rug in another colour: dyed on the photo, cut with the rug's own (extended) outline, so it covers exactly
      // where the old rug was visible
      if (kind === "piece" && isFlat(j.item) && a.paint && baseMasks[j.item.id]) {
        const rm = baseMasks[j.item.id], px = dyeSurface(base, rm, a.paint), pArea = pxBox(box, W, H, grow + 0.4);
        const piece = proPiece(px, plate, rm, pxBox(box, W, H, 0.03), pArea, othersOf(j.item.id), notPiece(px, rm, j.item.id, pArea, wallOf(px)));
        if (piece.cover >= 0.05) return { px, piece };
      }
      // the AI may change a rug's whole area (its outline misses bits, which would stay the old rug); a standing
      // piece only its own outline, a little wider
      const maskUrl = kind === "surface" ? editMaskFrom([plateMasks[j.item.id]], W, H, Math.round(W * 0.004)) : kind === "piece" && baseMasks[j.item.id] && !isFlat(j.item) ? editMaskFrom([baseMasks[j.item.id]], W, H, Math.round(W * 0.03)) : editMask(W, H, area);
      const req: AiBody = { mode: "variation", size, maskUrl, imageUrl: onPlate ? plateUrl : photoUrl, item: { name: j.item.title, current: kind === "free" ? `the empty area at ${j.item.title.toLowerCase()}` : j.item.current, target: a.target, box, group: j.item.group }, productImageUrl: a.productImageUrl, style: s.moodboard?.name, palette: m.palette, roomType: s.current ?? s.startRoom };
      const from = onPlate ? plate : base;
      for (let tries = 1; tries <= 2; tries++) {
        const raw = await pixels(await ai(req), W, H);
        // a wall or floor colour changes everywhere on purpose: only a piece's tones are brought back to the photo's
        const px = kind === "surface" ? raw : matchTone(from, raw, area);
        if (kind === "surface") return { px };
        if (driftOutside(from, px, area) > ALIGN_LIMIT) continue;
        if (kind === "piece") {
          const url = await up.put(`tmp-${j.item.id.replace(/[^a-zA-Z0-9_-]/g, "-")}-${j.alt}.jpg`, await toBlob(px, "image/jpeg"), "image/jpeg");
          const mk = (await segmentPhoto(url, [{ key: j.item.id, name: a.target }], W, H))[j.item.id];
          if (!mk) throw new Error("The alternative could not be outlined.");
          const pArea = pxBox(box, W, H, grow + 0.4);
          const piece = proPiece(px, plate, mk, pxBox(box, W, H, 0.03), pArea, othersOf(j.item.id), notPiece(px, mk, j.item.id, pArea, wallOf(px)));
          if (piece.cover >= 0.05 && !piece.clipped) return { px, piece };
          continue;
        }
        const cut = altMask(plate, px, box, grow);
        if (cut.usable) return { px, alpha: cut.alpha };
      }
      throw new Error("The alternative did not fit the photo.");
    }), PARALLEL, () => tick("Making the alternatives"));
    if (stopped()) throw new Error("Stopped.");

    // 4. the layers
    report({ wall, step: "Building the layers", done, total });
    const layers: Record<string, unknown> = {}, spots: Record<string, unknown> = {}, assets: Record<string, ItemAssets> = {};
    const saved: NonNullable<WallScene["layers"]> = [], skipped: string[] = [];
    const ORDER: Record<string, number> = { walls: 1, floor: 2, doors: 3 };
    const NOTE = "Only the main option for now: its alternatives didn't fit the photo. Make the wall again to try once more.";
    for (const item of items) {
      const kind = kindOf(item), at = placed.get(item.id), name = item.id.replace(/[^a-zA-Z0-9_-]/g, "-");
      const ok: (Made & { name: string; alt: number })[] = [];
      item.alts.forEach((a, i) => {
        const r = made[proJobs.findIndex((j) => j.item === item && j.alt === i)];
        if (r?.status === "fulfilled") ok.push({ ...(r.value as Made), name: a.name, alt: i });
      });
      /** Where option `i` of this item (0 = its main one, else alternative i - 1) comes from, in plain words. */
      const room3d = "the 3D room with the surface library (no AI)";
      const sourceFor = (i: number) => sources.get(item.id)?.[i] ?? (item.id === "walls" ? (i === 0 ? (fromLibrary ? room3d : "the empty room (AI picture), its wall repainted white (no AI)") : "the wall repainted (no AI)")
        : item.id === "floor" ? (i === 0 ? (fromLibrary ? room3d : "the empty room's own floor (AI picture)") : fromLibrary ? "the surface library's floor, laid by the 3D room (no AI)" : "AI edit of the empty room")
        : pieceIds.has(item.id) ? (i === 0 ? (built ? "added to the empty room by an AI edit" : "cut out of the AI photo") : "AI edit") : (i === 0 ? (fromLibrary ? room3d : "the empty room (AI picture)") : fromLibrary && (item.id === "doors" || item.id.startsWith("window-")) ? "recoloured (no AI)" : "AI edit"));
      const box = guide.boxes[item.id] as PctBox;
      const order = ORDER[item.id] ?? (item.id.startsWith("window-") ? 4 : at?.zOrder ?? 10);
      const hotspot = { id: name, title: item.title, visible: true, position: at?.hotspot ?? (({ x0, y0, x1, y1 }) => ({ x: Math.round((x0 + x1) / 2), y: Math.round((y0 + y1) / 2) }))(pxBox(box, W, H, 0)) };
      const thumbArea = pxBox(box, W, H, 0.25);
      if (kind === "piece") {
        // a piece is always drawn (the room underneath is empty), its main option cut from the photo itself
        const bm = baseMasks[item.id];
        const mArea = pxBox(box, W, H, (at?.cutPadding ?? 0.28) + 0.4);
        const main = built ? built.mains.get(item.id)?.piece ?? null : bm ? proPiece(base, plate, bm, pxBox(box, W, H, 0.03), mArea, othersOf(item.id), notPiece(base, bm, item.id, mArea, baseWall ??= wallOf(base))) : null;
        // never a gap where a piece stood: if one can't be cut, the whole wall uses the cut-outs over the photo
        if (!main || main.cover < 0.05) return giveUp(`${item.title} couldn't be cut out of the photo`);
        const variants = [{ px: base, piece: main, name: item.mainName, from: sourceFor(0) }, ...ok.filter((o) => o.piece).map((o) => ({ px: o.px, piece: o.piece!, name: o.name, from: sourceFor(o.alt + 1) }))];
        const colours: string[] = [], shadows: string[] = [], thumbs: string[] = [];
        // every option's three files saved together (the uploader keeps at most UPLOADS going)
        const files = await Promise.all(variants.map((v, i) => Promise.all([
          toBlob(v.piece.shadow, "image/jpeg").then((b) => up.put(`${name}-${i + 1}-shadow.jpg`, b, "image/jpeg")),
          toBlob(v.piece.colour, "image/jpeg").then((b) => up.put(`${name}-${i + 1}.jpg`, b, "image/jpeg")),
          toBlob(v.px, "image/jpeg", thumbArea, 260).then((b) => up.put(`${name}-${i + 1}-thumb.jpg`, b, "image/jpeg")),
        ])));
        for (const [sh, c, th] of files) { shadows.push(sh); colours.push(c); thumbs.push(th); }
        if (variants.length < 2 && !item.note) skipped.push(item.title);
        // soft-edged pieces (library walls) are added over their shadow; a layer is soft only if every option is
        // step 3: what the piece is (size, depth, shape, material), saved with its layer
        const pm3 = m.pieces.find((p) => p.id === item.id);
        const facts = layerFacts(pm3, at, (guide.outlines?.[item.id] ?? guide.boxes[item.id]) as [number, number, number, number] | undefined, !!pm3 && RECOLOURED.has(pm3.category));
        layers[name] = { title: item.title, group: item.group, order, visible: true, ...(facts ? { facts } : {}), blend: variants.every((v) => v.piece.soft) ? "pro-soft" : "pro", variations: colours, shadows, shadow: shadows[0], thumbnails: thumbs, variationNames: variants.map((v) => v.name), sources: variants.map((v) => v.from), ...(variants.length < 2 ? { note: item.note ?? NOTE } : {}), hotspot };
        assets[item.id] = { variations: colours, thumbnails: thumbs, names: variants.map((v) => v.name) };
        saved.push({ id: item.id, title: item.title, names: variants.map((v) => v.name) });
        continue;
      }
      // the wall colour: repainted on the empty room
      if (item.id === "walls" && item.alts.some((a) => a.paint)) {
        // white first (the default); "Plain white" among the options becomes the room's own colour
        const asWhite = whiteFirst(item, m.surfaces.wall);
        const roomWall = roomWallOf(room);
        const painted = await paintLayers(room, asWhite, roomWall);
        // the main option is the white wall itself, carved from the empty room; each colour is that wall repainted
        const own = roomWall;
        const [c0, s0] = await putOnBlack(`${name}-1`, onBlack(room, own));
        const urls = [c0], shadows = [s0], thumbs = [await up.put(`${name}-1-thumb.jpg`, await toBlob(room, "image/jpeg", thumbArea, 260), "image/jpeg")];
        const saved2 = await Promise.all(painted.map(async (p, i) => [...(await putOnBlack(`${name}-${i + 2}`, layerOnBlack(p.layer))), await up.put(`${name}-${i + 2}-thumb.jpg`, await toBlob(composite(room, p.layer), "image/jpeg", thumbArea, 260), "image/jpeg")] as const));
        for (const [c, sh, th] of saved2) { urls.push(c); shadows.push(sh); thumbs.push(th); }
        const names = [asWhite.mainName, ...painted.map((p) => p.name)];
        layers[name] = { title: item.title, group: item.group, order, visible: true, blend: "pro", variations: urls, shadows, shadow: shadows[0], thumbnails: thumbs, variationNames: names, sources: names.map((_, i) => sourceFor(i)), hotspot };
        assets[item.id] = { variations: urls, thumbnails: thumbs, names };
        saved.push({ id: item.id, title: item.title, names });
        continue;
      }
      // walls, floor, door, windows, wall decor: the main option is the item carved from the empty room (the floor
      // always: the background has none), or nothing for a free spot
      const mainMask = kind === "surface" ? plateMasks[item.id] : undefined;
      if (!ok.length && !(item.id === "floor" && floorMask)) {
        if (!item.note) skipped.push(item.title);
        if (at) spots[name] = { title: item.title, group: item.group, order, visible: true, variations: [], thumbnails: [], variationNames: [item.mainName], note: item.note ?? NOTE, hotspot };
        continue;
      }
      if (!ok.length && !item.note) skipped.push(item.title);
      const [c0, s0] = mainMask ? await putOnBlack(`${name}-1`, onBlack(room, mainMask)) : [blank, white];
      const urls = [c0], shadows = [s0], thumbs = [await up.put(`${name}-1-thumb.jpg`, await toBlob(kind === "free" ? base : plate, "image/jpeg", thumbArea, 260), "image/jpeg")];
      const saved3 = await Promise.all(ok.map(async (o, i) => [...(await putOnBlack(`${name}-${i + 2}`, kind === "surface" ? onBlack(o.px, plateMasks[item.id]) : layerOnBlack(cutLayer(o.px, cutOffWall(o.alpha!, o.px))))), await up.put(`${name}-${i + 2}-thumb.jpg`, await toBlob(o.px, "image/jpeg", thumbArea, 260), "image/jpeg")] as const));
      for (const [c, sh, th] of saved3) { urls.push(c); shadows.push(sh); thumbs.push(th); }
      const names = [item.mainName, ...ok.map((o) => o.name)];
      layers[name] = { title: item.title, group: item.group, order, visible: true, blend: "pro", variations: urls, shadows, shadow: shadows[0], thumbnails: thumbs, variationNames: names, sources: [sourceFor(0), ...ok.map((o) => sourceFor(o.alt + 1))], ...(ok.length ? {} : { note: item.note ?? NOTE }), hotspot };
      assets[item.id] = { variations: urls, thumbnails: thumbs, names };
      saved.push({ id: item.id, title: item.title, names });
    }
    if (!Object.keys(layers).length) return giveUp("nothing on this wall could be made into a layer");
    const composition = { preset: canvas.preset, pxPerCm: canvas.pxPerCm, wall: { lengthCm: canvas.lengthCm, heightCm: canvas.heightCm, x: canvas.wallX, y: canvas.wallY }, items: comp.items };
    // the layer algorithm's steps this wall went through, and the light it was made in (step 1)
    const algorithm = fromLibrary ? { steps: LAYER_ALGORITHM.filter((st) => st.step <= 6).map((st) => st.name), light: lightOf(m), onClick: LAYER_ALGORITHM[6].name } : undefined;
    const manifest = { mode: "pro", timings: timings(), method: fromLibrary ? "library" : built ? "built" : "taken-apart", ...(algorithm ? { algorithm } : {}), background: emptyUrl, photo: background, imageSize: { width: W, height: H }, layers, hotspots: spots, composition, enhancements: { brightness: 100, contrast: 100, saturation: 100 } };
    const manifestUrl = await up.put("manifest.json", new Blob([JSON.stringify(manifest)], { type: "application/json" }), "application/json");
    if (wall !== "room") void saveComposition(s, comp, { sceneKey: key, guideUrl, background: plateUrl, manifestUrl, assets });
    tick("Done");
    return { status: "ready", key, manifestUrl, assetsUrl: up.assetsUrl, background: plateUrl, layers: saved, skipped, ...(fromLibrary ? { library: true, ...(libStamp ? { libraryStamp: libStamp } : {}), ...(leftOut.length ? { leftOut } : {}), ...(facingWrong.length ? { facingWrong } : {}), ...(productsMissing.length ? { productsMissing } : {}) } : built ? { built: true } : {}), ...(strays ? { strays } : {}), timings: timings(), canvas: { preset: canvas.preset, width: W, height: H, pxPerCm: canvas.pxPerCm }, at: new Date().toISOString() };
  }

  // every alternative of every item, a few at a time
  type Job = { item: WallItem; alt: number };
  const jobs: Job[] = items.flatMap((item) => item.alts.map((_, alt) => ({ item, alt }))).filter((j) => !isPaint(j.item, j.alt));
  const results = await inBatches(jobs.map((j) => async (): Promise<{ px: Rgba; cut: AltCut }> => {
    if (stopped()) throw new Error("Stopped.");
    const box = guide.boxes[j.item.id], a = j.item.alts[j.alt], grow = placed.get(j.item.id)?.cutPadding ?? 0.28;
    const req: AiBody = { mode: "variation", size, maskUrl: editMask(canvas.width, canvas.height, pxBox(box as PctBox, canvas.width, canvas.height, grow)), imageUrl: /^https:/.test(background) ? background : baseData, item: { name: j.item.title, current: j.item.current, target: a.target, box, group: j.item.group }, productImageUrl: a.productImageUrl, style: s.moodboard?.name, palette: m.palette, roomType: s.current ?? s.startRoom };
    // an alternative is kept only when it sits in the photo like the original: same tones, the rest of the
    // photo untouched, the new piece whole (not cut off by its area) and not a re-lit rectangle
    for (let tries = 1; tries <= 2; tries++) {
      const raw = await pixels(await ai(req), base.width, base.height);
      const area = pxBox(box, base.width, base.height, grow);
      const px = matchTone(base, raw, area);
      if (driftOutside(base, px, area) > ALIGN_LIMIT) continue;
      const cut = altMask(base, px, box as PctBox, grow);
      if (!cut.usable) continue;
      // keep the layer off the other pieces' pixels, so swapping one piece never repaints another. Not for the
      // floor or a rug: the 3D guide doesn't line up with the photo, and keeping a new rug off the guide's table
      // legs punched leg-shaped holes in it where the old rug showed (the new rug's own cut follows the photo)
      if (guide.ids && j.item.id !== "floor" && !isFlat(j.item)) {
        const surface = j.item.id === "walls" || j.item.id === "floor";
        const others = new Set<number>();
        guide.ids.keys.forEach((k, i) => { if (k !== j.item.id && (surface || (k !== "walls" && k !== "floor"))) others.add(i + 1); });
        const shrink = Math.max(4, Math.round(base.width * 0.008));
        const area = { x0: Math.max(0, cut.box.x0 - shrink), y0: Math.max(0, cut.box.y0 - shrink), x1: Math.min(base.width, cut.box.x1 + shrink), y1: Math.min(base.height, cut.box.y1 + shrink) };
        cut.alpha = limitAlpha(cut.alpha, keepOff(guide.ids.data, base.width, base.height, others, area, shrink));
      }
      // a piece's or a shelf's cut-out never carries the old wall round it (the wall colour sits under it)
      if (j.item.id !== "walls" && j.item.id !== "floor") cut.alpha = cutOffWall(cut.alpha, px);
      return { px, cut };
    }
    throw new Error("The alternative did not fit the photo.");
  }), PARALLEL, () => tick("Making the alternatives"));
  if (stopped()) throw new Error("Stopped.");

  report({ wall, step: "Cutting the layers", done, total });
  const layers: Record<string, unknown> = {};
  const assets: Record<string, ItemAssets> = {};
  /** Items with nothing to swap: clickable spots kept apart from the layers (the Generator PRO viewer reads only layers). */
  const spots: Record<string, unknown> = {};
  const saved: NonNullable<WallScene["layers"]> = [];
  const skipped: string[] = [];
  for (const item of items) {
    if (item.id === "walls" && item.alts.some((a) => a.paint)) {
      // the wall colour, repainted on the photo: drawn over it only when picked, so the main option is empty
      const painted = await paintLayers(base, item);
      const name = item.id;
      const at = placed.get(item.id);
      const wb = guide.boxes["walls"] ? pxBox(guide.boxes["walls"] as PctBox, base.width, base.height, 0) : { x0: 0, y0: 0, x1: base.width, y1: base.height };
      const blank = await up.put("none.webp", await toBlob({ data: new Uint8ClampedArray(4), width: 1, height: 1 }, "image/webp"), "image/webp");
      const urls = [blank], thumbs = [await up.put(`${name}-1-thumb.jpg`, await toBlob(base, "image/jpeg", wb, 260), "image/jpeg")];
      for (const [i, p] of painted.entries()) {
        urls.push(await up.put(`${name}-${i + 2}.webp`, await toBlob(p.layer, "image/webp"), "image/webp"));
        thumbs.push(await up.put(`${name}-${i + 2}-thumb.jpg`, await toBlob(composite(base, p.layer), "image/jpeg", wb, 260), "image/jpeg"));
      }
      const names = [item.mainName, ...painted.map((p) => p.name)];
      assets[item.id] = { variations: urls, thumbnails: thumbs, names };
      // drawn right over the photo, under every swapped piece: a new piece that reaches past the old one's
      // outline is never painted over
      layers[name] = { title: item.title, group: item.group, order: 0.5, visible: true, variations: urls, thumbnails: thumbs, variationNames: names, hotspot: { id: name, title: item.title, visible: true, position: at?.hotspot ?? { x: Math.round((wb.x0 + wb.x1) / 2), y: Math.round(wb.y0 + (wb.y1 - wb.y0) * 0.15) } } };
      saved.push({ id: item.id, title: item.title, names });
      continue;
    }
    const ok: { px: Rgba; cut: AltCut; name: string }[] = [];
    item.alts.forEach((a, i) => {
      const r = results[jobs.findIndex((j) => j.item === item && j.alt === i)];
      if (r?.status === "fulfilled") { const v = r.value as { px: Rgba; cut: AltCut }; ok.push({ ...v, name: a.name }); }
    });
    if (!ok.length) {
      // still clickable: its hotspot opens what it is, with no layer to swap
      if (!item.note) skipped.push(item.title);
      const at = placed.get(item.id);
      if (at) spots[item.id.replace(/[^a-zA-Z0-9_-]/g, "-")] = {
        title: item.title, group: item.group, order: at.zOrder, visible: true, variations: [], thumbnails: [], variationNames: [item.mainName],
        note: item.note ?? "Only the main option for now: its alternatives didn't fit the photo. Make the wall again to try once more.",
        hotspot: { id: item.id, title: item.title, visible: true, position: at.hotspot },
      };
      continue;
    }
    // each alternative is cut to its own shape; the main option covers wherever any of them drew,
    // and since it is the photo itself it never shows a seam
    const all = unionAlpha(ok.map((o) => o.cut));
    const area = alphaBox(all, base.width, base.height, ok[0].cut.box);
    const variants = [{ px: base, alpha: all, name: item.mainName }, ...ok.map((o) => ({ px: o.px, alpha: o.cut.alpha, name: o.name }))];
    const piece = pxBox(guide.boxes[item.id] as PctBox, base.width, base.height, 0.03);
    const name = item.id.replace(/[^a-zA-Z0-9_-]/g, "-");
    const urls: string[] = [], thumbs: string[] = [];
    for (const [i, v] of variants.entries()) {
      const layer = i === 0 ? cutLayer(v.px, v.alpha) : cutAlt(base, v.px, v.alpha, piece, 8, /rug|carpet/i.test(`${item.id} ${item.title}`));
      const blob = await toBlob(layer, "image/webp");
      urls.push(await up.put(`${name}-${i + 1}.${blob.type === "image/webp" ? "webp" : "png"}`, blob, blob.type));
      const t = await toBlob(composite(base, layer), "image/jpeg", area, 260);
      thumbs.push(await up.put(`${name}-${i + 1}-thumb.jpg`, t, "image/jpeg"));
    }
    const at = placed.get(item.id);
    const c = at?.hotspot ?? centreOf(all, base.width, area);
    assets[item.id] = { variations: urls, thumbnails: thumbs, names: variants.map((v) => v.name) };
    layers[name] = {
      title: item.title, group: item.group, order: at?.zOrder ?? 10, visible: true,
      variations: urls, thumbnails: thumbs, variationNames: variants.map((v) => v.name),
      hotspot: { id: name, title: item.title, visible: true, position: c },
    };
    saved.push({ id: item.id, title: item.title, names: variants.map((v) => v.name) });
  }
  // Even if no alternatives succeeded, the original photo and its item hotspots
  // remain a usable wall; never discard that photo after an outlining timeout.
  const composition = { preset: canvas.preset, pxPerCm: canvas.pxPerCm, wall: { lengthCm: canvas.lengthCm, heightCm: canvas.heightCm, x: canvas.wallX, y: canvas.wallY }, items: comp.items };
  const manifest = { background, imageSize: { width: base.width, height: base.height }, layers, hotspots: spots, composition, enhancements: { brightness: 100, contrast: 100, saturation: 100 } };
  const manifestUrl = await up.put("manifest.json", new Blob([JSON.stringify(manifest)], { type: "application/json" }), "application/json");
  if (wall !== "room") void saveComposition(s, comp, { sceneKey: key, guideUrl, background, manifestUrl, assets });
  tick("Done");
  return { status: "ready", key, manifestUrl, assetsUrl: up.assetsUrl, background, layers: saved, skipped, simple: simple || "the layered way could not be used", timings: timings(), canvas: { preset: canvas.preset, width: canvas.width, height: canvas.height, pxPerCm: canvas.pxPerCm }, at: new Date().toISOString() };
}

/** Record a finished wall in the database too, so the scene is found from any device (best effort). */
async function publish(s: JourneyState, wall: Pic, scene: WallScene) {
  const layoutId = s.layouts[s.chosenLayout ?? 0]?.id;
  if (!s.projectId || !s.roomId || !layoutId || !scene.manifestUrl) return;
  try {
    const view = wall === "room" ? "room" : `wall_${wall.toLowerCase()}`;
    const { data } = await supabase.from("showroom_scenes").select("version").eq("project_id", s.projectId).eq("room_id", s.roomId).eq("layout_id", layoutId).eq("view", view).order("version", { ascending: false }).limit(1);
    await supabase.from("showroom_scenes").insert({ project_id: s.projectId, room_id: s.roomId, layout_id: layoutId, view, manifest_url: scene.manifestUrl, assets_url: scene.assetsUrl, status: "ready", version: (data?.[0]?.version ?? 0) + 1 });
  } catch {
    /* the journey keeps its own copy */
  }
}

/** A mask for a swap: opaque everywhere except the item's area, which the picture model may change. */
function editMask(width: number, height: number, area: { x0: number; y0: number; x1: number; y1: number }): string | undefined {
  try {
    const c = document.createElement("canvas");
    c.width = width; c.height = height;
    const g = c.getContext("2d")!;
    g.fillStyle = "#000";
    g.fillRect(0, 0, width, height);
    g.clearRect(area.x0, area.y0, area.x1 - area.x0, area.y1 - area.y0);
    return c.toDataURL("image/png");
  } catch {
    return undefined;
  }
}

/* ---------- the whole room, with one runner per page ---------- */

type Listener = (p: Progress | null) => void;
let running: { stop: boolean } | null = null;
let progress: Progress | null = null;
const listeners = new Set<Listener>();
const emit = (p: Progress | null) => { progress = p; listeners.forEach((l) => l(p)); };
export const isRunning = () => !!running;
export const currentProgress = () => progress;
export function onProgress(l: Listener) { listeners.add(l); return () => { listeners.delete(l); }; }
export function stopMaking() { if (running) running.stop = true; }

/** Which walls still need a picture: never made, failed, or made from an older version of the room. */
export function wallsToMake(s: JourneyState, lib?: Map<string, LibAsset>): Pic[] {
  const m = buildModel(s);
  // the four walls only: the whole-room picture is still made with the image AI (some 15–25 calls), so it is made
  // only when the person asks for it by its own button, never with the walls
  return WALLS.filter((w) => {
    const sc = s.showroom?.scenes?.[w];
    // a wall where a picked shop product couldn't be drawn yet is made again too (when the person asks)
    return !sc || sc.status !== "ready" || sc.key !== wallKey(s, m, w) || !!sc.productsMissing?.some((x) => !x.permanent) || libraryChanged(sc, m, w, lib);
  });
}

/** A library wall whose library pictures were remade, approved or unapproved since it was made (see libraryStamp). */
export function libraryChanged(sc: WallScene | undefined, m: ShowroomModel, wall: Pic, lib?: Map<string, LibAsset>): boolean {
  return !!(lib && sc?.library && sc.libraryStamp && wall !== "room" && libraryStamp(m, wall, (p) => seenOn(p, wall), lib) !== sc.libraryStamp);
}

/**
 * Make every wall that needs it. `get` reads the latest journey state and `save` stores one wall's scene,
 * so the result lands even if the person moved on to another screen meanwhile.
 */
export async function makeRoomPictures(get: () => JourneyState, save: (wall: Pic, scene: WallScene) => void, walls = wallsToMake(get()), method: Method = DEFAULT_METHOD) {
  if (running) return;
  if (LIBRARY_ONLY) method = "library";
  if (!WHOLE_ROOM_PICTURE) walls = walls.filter((w) => w !== "room");
  const run = { stop: false };
  running = run;
  try {
    // two walls at a time where the device has the memory for it (each holds its pieces' options as full-size
    // pictures while it is made): the AI's wait for one wall overlaps the other's work
    const queue = [...walls];
    const one = async () => {
      for (let wall = queue.shift(); wall && !run.stop; wall = queue.shift()) {
        const s = get(), m = buildModel(s), key = wallKey(s, m, wall);
        save(wall, { status: "making", key, at: new Date().toISOString() });
        try {
          const scene = await makeWall(s, m, wall, emit, () => run.stop, method);
          save(wall, scene);
          void publish(get(), wall, scene);
        } catch (e) {
          const msg = e instanceof Error ? e.message : "The picture could not be made.";
          save(wall, { status: "failed", key, error: msg, at: new Date().toISOString() });
          if (/credits|blocked|sign in/i.test(msg)) { queue.length = 0; break; }
        }
      }
    };
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 4;
    await Promise.all(Array.from({ length: memory >= 8 ? 2 : 1 }, one));
  } finally {
    running = null;
    emit(null);
  }
}

/**
 * Where the wall, floor, door and windows are in a picture made from an empty 3D view (renderGuide, same size): the
 * floor below the wall's foot (a straight line in these views), doors and windows from the view's id render, the
 * wall the rest above the floor. 0/1 masks by surface id.
 */
export function surfacesFromGuide(g: { width: number; height: number; boxes: Record<string, [number, number, number, number]>; ids?: { data: ArrayLike<number>; keys: string[] } }, keys: string[], W: number, H: number): Record<string, Float32Array> {
  const out: Record<string, Float32Array> = {};
  const fb = g.boxes.floor, floorTop = fb ? Math.round((fb[1] / 100) * H) : H;
  const idAt = (x: number, y: number) => {
    if (!g.ids) return "";
    const v = g.ids.data[Math.min(g.height - 1, Math.floor((y * g.height) / H)) * g.width + Math.min(g.width - 1, Math.floor((x * g.width) / W))];
    return v ? g.ids.keys[v - 1] ?? "" : "";
  };
  for (const k of keys) {
    const m = new Float32Array(W * H);
    let n = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const id = idAt(x, y), opening = id === "doors" || id.startsWith("window-");
      const on = k === "floor" ? y >= floorTop : k === "walls" ? y < floorTop && !opening : id === k;
      if (on) { m[y * W + x] = 1; n++; }
    }
    if (n) out[k] = m;
  }
  return out;
}

/**
 * The wall as the fill found it (`fill`), and also every pixel where the 3D view has the wall (`guideWall`), above
 * row `top` (the skirting), whose colour is the wall's own in any light: the same chromaticity as the filled wall
 * (brightness aside). So a streak of sun or a dark corner the fill stopped at is the wall too.
 */
/**
 * The wall paint never leaves the wall: a pale door, its glass and a window are "wall-coloured" to the colour fill
 * (a white wall is matched on low saturation alone), and were painted with it, the door's top half in the wall's new
 * colour and its glass mottled. Kept to where the empty 3D view has the wall itself (1 px of slack for its edge).
 */
export function onlyWall(fill: Float32Array, guideWall: ArrayLike<number>, W: number): Float32Array {
  const out = new Float32Array(fill.length);
  const at = (q: number) => q >= 0 && q < guideWall.length && guideWall[q] >= 0.5;
  for (let p = 0; p < fill.length; p++) {
    if (fill[p] < 0.5) continue;
    const x = p % W;
    if (at(p) || (x > 0 && at(p - 1)) || (x < W - 1 && at(p + 1)) || at(p - W) || at(p + W)) out[p] = fill[p];
  }
  return out;
}

export function wallInLight(img: Rgba, fill: Float32Array, guideWall: Float32Array, top: number): Float32Array {
  const ch = (p: number) => { const i = p * 4, t = img.data[i] + img.data[i + 1] + img.data[i + 2] + 1; return [img.data[i] / t, img.data[i + 1] / t]; };
  const rs: number[] = [], gs: number[] = [];
  for (let p = 0; p < fill.length; p += 7) if (fill[p] >= 0.5) { const [r, g] = ch(p); rs.push(r); gs.push(g); }
  if (rs.length < 12) return fill;
  const med = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1], r0 = med(rs), g0 = med(gs);
  const out = new Float32Array(fill);
  for (let p = 0; p < out.length; p++) {
    if (out[p] >= 0.5 || !guideWall[p] || Math.floor(p / img.width) >= top) continue;
    const i = p * 4, l = img.data[i] * 0.299 + img.data[i + 1] * 0.587 + img.data[i + 2] * 0.114;
    const [r, g] = ch(p);
    if (l > 25 && Math.abs(r - r0) <= 0.025 && Math.abs(g - g0) <= 0.025) out[p] = 1;
  }
  return out;
}
