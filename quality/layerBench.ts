/**
 * Layer quality benchmark: how well a wall picture's layers are ordered and cut.
 *
 * For every benchmark room and wall, the app's own 3D model is ray-traced at the camera the app uses (angle and
 * floor depth per layout box), which gives the ground truth: which piece every pixel shows, and how far each piece
 * is from the camera. From it come a "photo" (pieces shaded, with contact shadows on the floor) and an "empty room"
 * (no standing pieces), and a Gemini-like outline per piece (its visible pixels, rounded and with gaps closed).
 * Then the real pipeline runs on them: the wall rule and `flatIntrusion` (what runner.ts's notPiece takes out),
 * `proPiece` (shadow + colour layer) and `composeWall` (drawing order). The layers are drawn in a new room colour
 * and measured against the truth drawn in the same colour.
 *
 * Metrics (per wall, %; lower is better):
 *   wrongOwner     pixels that show a different piece (or the room) than they should: order and cutting together
 *   orderInversion pairs of layers that overlap where the farther piece is drawn on top of the nearer one
 *   overlapPieces  layer pixels that belong to another piece ("unnecessary overlap")
 *   overlapRoom    layer pixels that are the room (old wall or floor travelling with the piece)
 *   missing        a piece's own visible pixels its layer lacks (trimmed legs, holes)
 *   doubleCover    pixels claimed by two or more layers
 *   shadowOnFront  a piece's shadow darkening a piece that stands in front of it
 *   compositeError mean colour error of the rebuilt wall against the truth (in % of full scale)
 * score = 100 − the weighted sum (WEIGHTS), so 100 is perfect.
 *
 * Methods (runner.ts's Method): "taken-apart" (cut out of one photo), "built" (added to the empty room one edit at a
 * time) and "library" (the default for walls, and how a picked shop product is shown: every piece a ready-made
 * piece, placed by its 3D box at the library camera with `placePiece`, its shadow drawn from its outline with
 * `castShadow`). The library's pieces are made once by the AI from a 3D sketch or a product's photos; here each is
 * the piece itself rendered alone at the same camera (an ideal one: the AI's own drift isn't measured), never
 * recoloured, as a shop product's piece is shown.
 */
import * as THREE from "three";
import { buildModel, seenOn, type ShowroomModel } from "@/journey/showroom3d/model";
import { buildScene, elevationCamera, floorDepthFor, keepInFrame, outlineBox, pitchFor, screenBox, wallViewExtent } from "@/journey/showroom3d/scene";
import { canvasFor, composeWall, wallLength } from "@/journey/wallScenes/composition";
import { addedByEdit, drawPro, notPieceMask, pasteRegion, proPiece } from "@/journey/wallScenes/proLayers";
import { FILLS_PLACE, cleanPiece, coreBox, exactBox, keepOffOthers, matteToSketch, opaqueBox } from "@/journey/library/compose";
import { pieceLayer } from "@/journey/wallScenes/layerAlgorithm";
import { checkPlacement } from "@/journey/wallScenes/placementCheck";
import { LIB_CAMERA, LIB_LIGHT, keyFor } from "@/journey/library/pieceLibrary";
import { sampleRoom } from "@/journey/library/reference";
import { morph, pxBox, type PctBox, type Rgba } from "@/journey/wallScenes/layers";
import type { JourneyState } from "@/journey/state";

type Wall = "A" | "B" | "C" | "D";
export const WALLS: Wall[] = ["A", "B", "C", "D"];
export const WEIGHTS = { wrongOwner: 0.25, orderInversion: 0.15, overlapPieces: 0.15, overlapRoom: 0.1, missing: 0.15, doubleCover: 0.05, shadowOnFront: 0.05, compositeError: 0.1 } as const;
export type Metrics = Record<keyof typeof WEIGHTS, number>;
/** How the layers are made (runner.ts's Method): cut out of one photo, or built up from the empty room piece by piece. */
export type BenchMethod = "taken-apart" | "built" | "library" | "realistic";
export type WallResult = { room: string; wall: Wall; pieces: number; metrics: Metrics; score: number; worst: string[]; image?: Rgba; /** The wall check each library piece gets in the app (placementCheck.ts): reported beside the score, never part of it. */ placement?: { id: string; name: string; check: ReturnType<typeof checkPlacement> }[] };

const WIDTH = 240;
export const ROOM_OLD = { wall: [214, 204, 190], floor: [150, 110, 80] }, ROOM_NEW = { wall: [120, 138, 150], floor: [92, 64, 46] };

/** Deterministic colour noise, so fabric and wood have texture (like a photo) and runs repeat exactly. */
const noise = (x: number, y: number) => { const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return n - Math.floor(n) - 0.5; };
const hue = (id: string) => {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  // mix the bits, so ids that differ only in their last character (lay-1, lay-2) don't get nearly the same colour
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b) >>> 0; h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35) >>> 0; h ^= h >>> 16;
  return h >>> 1; // 31 bits: pieceColour's >> stays positive
};
const pieceColour = (id: string): number[] => { const h = hue(id); return [70 + (h % 120), 60 + ((h >> 7) % 110), 55 + ((h >> 14) % 100)]; };

export type Trace = { id: Int16Array; ids: string[]; light: Float32Array; pos: Float32Array; normal: Float32Array };
/** The light every trace used until the realistic method: one fixed direction in the world, the same on every wall. */
const FIXED_LIGHT = new THREE.Vector3(0.35, 0.8, 0.5).normalize();

function idOf(o: THREE.Object3D | null): string {
  for (; o; o = o.parent) if (o.userData.id) return o.userData.id as string;
  return "other";
}
const shown = (o: THREE.Object3D) => { for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false; return true; };

/** Which item every pixel shows (ray-traced), how it's lit, and where it is in the room. */
export function trace(scene: THREE.Scene, camera: THREE.Camera, W: number, H: number, L: THREE.Vector3 = FIXED_LIGHT): Trace {
  scene.updateMatrixWorld(true);
  const meshes: THREE.Object3D[] = [];
  scene.traverse((o) => { if ((o as THREE.Mesh).isMesh && shown(o)) meshes.push(o); });
  const rc = new THREE.Raycaster(), ndc = new THREE.Vector2(), n = new THREE.Vector3(), nc = new THREE.Vector3();
  camera.updateMatrixWorld(true);
  const ids: string[] = [], index = new Map<string, number>();
  const out: Trace = { id: new Int16Array(W * H).fill(-1), ids, light: new Float32Array(W * H), pos: new Float32Array(W * H * 3), normal: new Float32Array(W * H * 3) };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    ndc.set(((x + 0.5) / W) * 2 - 1, -(((y + 0.5) / H) * 2 - 1));
    rc.setFromCamera(ndc, camera);
    const hit = rc.intersectObjects(meshes, false)[0];
    if (!hit) continue;
    const id = idOf(hit.object), p = y * W + x;
    if (!index.has(id)) { index.set(id, ids.length); ids.push(id); }
    out.id[p] = index.get(id)!;
    n.copy(hit.face?.normal ?? new THREE.Vector3(0, 0, 1)).transformDirection(hit.object.matrixWorld);
    out.light[p] = 0.62 + 0.38 * Math.max(0, n.dot(L));
    // the surface's direction as the camera sees it (x right, y up, z towards the camera): the 3D room's normal pass
    nc.copy(n).transformDirection(camera.matrixWorldInverse);
    out.normal.set([nc.x, nc.y, nc.z], p * 3);
    out.pos.set([hit.point.x, hit.point.y, hit.point.z], p * 3);
  }
  return out;
}

/** The picture of a trace: room colours given, pieces in their own colours, contact shadows if `shade`. */
export function paint(t: Trace, W: number, H: number, room: typeof ROOM_OLD, shade: ((p: number) => number) | null): Rgba {
  const img = { data: new Uint8ClampedArray(W * H * 4), width: W, height: H };
  for (let p = 0; p < W * H; p++) {
    const i = t.id[p], id = i >= 0 ? t.ids[i] : "sky", x = p % W, y = (p - x) / W;
    let c: number[];
    if (id === "walls") c = room.wall;
    else if (id === "floor") { const k = 1 + 0.07 * Math.sin((t.pos[p * 3] + t.pos[p * 3 + 2]) * 30); c = room.floor.map((v) => v * k); }
    else if (id === "doors" || id.startsWith("window-")) c = [232, 230, 224];
    else if (id === "sky" || id === "other") c = [205, 220, 235];
    else c = pieceColour(id).map((v, k) => v + noise(x + k * 7, y) * 14);
    const s = (id === "sky" ? 1 : t.light[p]) * (shade ? shade(p) : 1);
    img.data.set([c[0] * s, c[1] * s, c[2] * s, 255], p * 4);
  }
  return img;
}

/** make-library-piece's light, in the library camera's space (x right, y up, z towards the camera): upper left. */
export const STUDIO_LIGHT = new THREE.Vector3(-0.45, 0.6, 0.66).normalize();

/**
 * A ready-made piece as the AI really makes it, not the ideal sketch (deterministic per piece): its colour a little
 * off (±4% a channel), its edge rough (about a fifth of the edge pixels gained or lost), and a soft shadow pool left
 * under it on the transparent background (cleanPiece has to take it away).
 */
export function aiDrift(a: Rgba, id: string) {
  const { width: w, height: h, data: d } = a, seed = hue(id) % 997;
  const drift = [0, 1, 2].map((c) => 1 + 0.08 * (((hue(id + c) % 1000) / 1000) - 0.5));
  for (let p = 0; p < w * h; p++) if (d[p * 4 + 3]) for (let c = 0; c < 3; c++) d[p * 4 + c] = d[p * 4 + c] * drift[c];
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && d[(y * w + x) * 4 + 3] > 0;
  const flips: [number, number, boolean][] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const me = on(x, y), edge = [on(x - 1, y), on(x + 1, y), on(x, y - 1), on(x, y + 1)].some((v) => v !== me);
    if (edge && noise(x + seed, y * 3 + seed) > 0.3) flips.push([x, y, !me]);
  }
  // gained pixels first (they take a neighbour's colour), then the lost ones
  for (const [x, y, add] of flips) {
    if (!add) continue;
    const from = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]].find(([u, v]) => on(u, v));
    if (!from) continue;
    const j = (from[1] * w + from[0]) * 4;
    d.set([d[j], d[j + 1], d[j + 2], 255], (y * w + x) * 4);
  }
  for (const [x, y, add] of flips) if (!add) d[(y * w + x) * 4 + 3] = 0;
  const b = opaqueBox(a);
  if (!b) return;
  const cx = (b.x0 + b.x1) / 2, rx = (b.x1 - b.x0) * 0.55, ry = Math.max(2, (b.y1 - b.y0) * 0.04), cy = b.y1 - 1;
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry) && y < h; y++) for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
    if (x < 0 || x >= w || y < 0 || on(x, y)) continue;
    const r = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
    if (r <= 1) d.set([38, 34, 30, Math.round(170 * (1 - r * 0.6))], (y * w + x) * 4);
  }
}

type Piece = { id: string; category: string; box: PctBox; depth: number; vis: Float32Array; blob: Float32Array; foot: { x0: number; x1: number; z0: number; z1: number } };

/** One wall of one room through the pipeline, measured. */
export function benchWall(s: JourneyState, roomName: string, wall: Wall, keepImage = false, method: BenchMethod = "taken-apart"): WallResult | null {
  const m: ShowroomModel = buildModel(s);
  // the library's pictures all use its one fixed camera (runner.ts: fromLibrary)
  // realistic: the library method under real conditions (see README): twice the size, the room lit by its own sun,
  // every ready-made piece as the AI makes it (studio light, colour drift, a rough edge, a shadow pool left under it)
  const real = method === "realistic";
  const lib = method === "library" || real;
  const floorM = lib ? Math.max(1.2, floorDepthFor(m, wall)) : floorDepthFor(m, wall), pitch = lib ? (LIB_CAMERA.pitchDeg * Math.PI) / 180 : pitchFor(m, wall);
  const ext = wallViewExtent(m.room, wall, floorM, pitch);
  const k2 = real ? 2 : 1, W = WIDTH * k2, H = Math.max(96 * k2, Math.min(200 * k2, Math.round((W * ext.h) / ext.w)));
  const onWall: ShowroomModel = { ...m, openings: m.openings.filter((o) => o.wall === wall), pieces: m.pieces.filter((p) => seenOn(p, wall) && (p.category !== "rug" || floorM > 0)), extras: [] };
  const standing = onWall.pieces.filter((p) => p.category !== "rug");
  if (!standing.length) return null;

  const camera = elevationCamera(m.room, wall, W / H, floorM, pitch);
  const full = buildScene(onWall, false);
  if (floorM > 0) full.scene.traverse((o) => { if (o.userData.id === "walls" && o.userData.wall && o.userData.wall !== wall) o.visible = false; });
  keepInFrame(full.scene, camera, wallLength(m, wall) / 2);
  camera.updateMatrixWorld(true);
  // the empty room keeps the rugs (they are surface layers, not pieces)
  const empty = buildScene({ ...onWall, pieces: onWall.pieces.filter((p) => p.category === "rug") }, false);
  if (floorM > 0) empty.scene.traverse((o) => { if (o.userData.id === "walls" && o.userData.wall && o.userData.wall !== wall) o.visible = false; });

  // the room's light: realistic, the 3D room's own daylight (its sun, in through the first window); else the fixed one
  const roomL = real ? new THREE.Vector3().subVectors(full.sun.position, full.sun.target.position).normalize() : FIXED_LIGHT;
  const tPhoto = trace(full.scene, camera, W, H, roomL), tPlate = trace(empty.scene, camera, W, H, roomL);
  const rc = roomL.clone().transformDirection(camera.matrixWorldInverse), roomCam = [rc.x, rc.y, rc.z] as const;
  const camPos = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld), dir = new THREE.Vector3();
  camera.getWorldDirection(dir);

  // pieces: screen box, distance from the camera (nearest corner), visible pixels, a segmentation-like outline
  const all: PxBox0 = { x0: 0, y0: 0, x1: W, y1: H };
  const pieces: Piece[] = [];
  for (const o of full.scene.children) {
    const id = o.userData.id as string | undefined;
    const pm = id ? standing.find((p) => p.id === id) : undefined;
    if (!pm) continue;
    const box = screenBox(o, camera);
    if (!box) continue;
    const bb = new THREE.Box3().setFromObject(o);
    let depth = Infinity;
    for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) depth = Math.min(depth, new THREE.Vector3(x, y, z).sub(camPos).dot(dir));
    const k = tPhoto.ids.indexOf(id!);
    const vis = new Float32Array(W * H);
    let n = 0;
    if (k >= 0) for (let p = 0; p < vis.length; p++) if (tPhoto.id[p] === k) { vis[p] = 1; n++; }
    if (n < 30) continue; // hardly visible: not a layer worth measuring
    const blob = morph(morph(morph(vis, W, all, 2, true), W, all, 4, true), W, all, 4, false);
    pieces.push({ id: id!, category: pm.category, box, depth, vis, blob, foot: { x0: bb.min.x, x1: bb.max.x, z0: bb.min.z, z1: bb.max.z } });
  }
  if (!pieces.length) return null;

  // contact shadows: floor (and rugs) darken near each piece's footprint, like a real photo
  const isRoom = (t: Trace, p: number) => { const i = t.id[p]; const id = i >= 0 ? t.ids[i] : "sky"; return id === "floor" || !standing.some((q) => q.id === id); };
  const shadeBy = (t: Trace, by: Piece[]) => (p: number) => {
    if (!isRoom(t, p) || t.pos[p * 3 + 1] > 0.05) return 1;
    const x = t.pos[p * 3], z = t.pos[p * 3 + 2];
    let k = 1;
    for (const q of by) {
      const dx = Math.max(q.foot.x0 - x, 0, x - q.foot.x1), dz = Math.max(q.foot.z0 - z, 0, z - q.foot.z1);
      k *= 1 - 0.45 * Math.exp(-Math.hypot(dx, dz) / 0.12);
    }
    return k;
  };
  const shade = shadeBy(tPhoto, pieces);
  const photo = paint(tPhoto, W, H, ROOM_OLD, shade), plate = paint(tPlate, W, H, ROOM_OLD, null);
  const truthNew = paint(tPhoto, W, H, ROOM_NEW, shade), plateNew = paint(tPlate, W, H, ROOM_NEW, null);

  // what runner.ts's notPiece takes out: wall the empty room shows the same, floor and rugs seen inside
  let floorTop = H;
  const fk = tPlate.ids.indexOf("floor");
  for (let p = 0; p < W * H && fk >= 0; p++) if (tPlate.id[p] === fk) { floorTop = Math.floor(p / W); break; }
  const wk = tPlate.ids.indexOf("walls");
  const surface = new Float32Array(W * H), wallTruth = new Float32Array(W * H), anyPiece = new Uint8Array(W * H);
  for (let p = floorTop * W; p < surface.length; p++) surface[p] = 1;
  for (let p = 0; p < wallTruth.length; p++) if (tPlate.id[p] === wk) wallTruth[p] = 1;
  for (const q of pieces) for (let p = 0; p < anyPiece.length; p++) if (q.blob[p] >= 0.3) anyPiece[p] = 1;

  // the pipeline: one layer per piece
  type Layer = Piece & { alpha: Float32Array; shadow: Uint8ClampedArray; colour: Rgba; z: number };
  const layers: Layer[] = [], placement: NonNullable<WallResult["placement"]> = [];
  const boxes: Record<string, [number, number, number, number]> = Object.fromEntries(pieces.map((q) => [q.id, q.box]));
  const comp = composeWall(m, wall, boxes, canvasFor(Math.round(wallLength(m, wall) * 100), Math.round(m.room.h * 100)), []);
  const zOf = (id: string) => comp.items.find((it) => it.key === id)?.zOrder ?? 10;
  const asLayer = (q: Piece, made: { shadow: Rgba; colour: Rgba }): Layer => {
    // the piece is where its shadow image is black (the colour image is opaque black around it, drawn with lighten)
    const shadow = new Uint8ClampedArray(W * H), alpha = new Float32Array(W * H);
    for (let p = 0; p < shadow.length; p++) { shadow[p] = made.shadow.data[p * 4]; alpha[p] = shadow[p] < 40 ? 1 : 0; }
    return { ...q, alpha, shadow, colour: made.colour, z: zOf(q.id) };
  };
  // the 3D room's id render (renderGuide's ids): which item each pixel shows, front-most
  const idsOf = { data: Uint16Array.from(tPhoto.id, (v) => v + 1), keys: tPhoto.ids };
  // a piece's whole outline at this camera, every other item hidden (renderGuide's alone): q.vis is only what shows
  const aloneOf = (id: string) => {
    const aloneScene = buildScene({ ...onWall, pieces: onWall.pieces.filter((p) => p.id === id) }, false).scene;
    if (floorM > 0) aloneScene.traverse((o) => { if (o.userData.id === "walls" && o.userData.wall && o.userData.wall !== wall) o.visible = false; });
    keepInFrame(aloneScene, camera, wallLength(m, wall) / 2);
    const ta = trace(aloneScene, camera, W, H), ka = ta.ids.indexOf(id), within = new Uint8Array(W * H);
    for (let p = 0; p < W * H; p++) if (ka >= 0 && ta.id[p] === ka) within[p] = 1;
    return within;
  };
  if (lib) {
    // runner.ts's fromTheLibrary: every piece a ready-made piece (here the piece rendered alone at this camera, whole),
    // its opaque box stretched to the piece's 3D box (placePiece), its shadow from its outline (castShadow)
    const picked = new Set(WALLS.flatMap((w) => s.walls?.[w]?.items ?? []).filter((it) => it.ref && it.choice?.productId).map((it) => it.ref!));
    for (const q of pieces) {
      // the ready-made piece: the library's sample piece of its kind and style at its typical size (reference.ts's
      // sketch, which the AI makes real), or for a picked shop product the sketch at the room piece's own size
      // (productPieces.ts's makeProductPiece); seen by the library camera, in this piece's colours
      const pm = m.pieces.find((p) => p.id === q.id)!;
      const sample = sampleRoom(keyFor(pm, wall), picked.has(q.id) ? { w: pm.w, d: pm.d, h: pm.h } : undefined);
      const sCam = elevationCamera(sample.m.room, "A", 1.5, LIB_CAMERA.floorM, (LIB_CAMERA.pitchDeg * Math.PI) / 180);
      const sScene = buildScene(sample.m, false).scene;
      sScene.traverse((o) => { if (o.userData.id === "walls" && o.userData.wall && o.userData.wall !== "A") o.visible = false; });
      // realistic: lit as make-library-piece asks the AI ("soft even daylight from the upper left", camera space)
      sCam.updateMatrixWorld(true);
      const studio = STUDIO_LIGHT.clone().transformDirection(sCam.matrixWorld);
      const AW = 360 * (real ? 1.5 : 1), AH = 240 * (real ? 1.5 : 1), t = trace(sScene, sCam, AW, AH, real ? studio : FIXED_LIGHT), k = t.ids.indexOf(sample.id);
      if (k >= 0) t.ids[k] = q.id; // painted in this piece's own colour
      const look = paint(t, AW, AH, ROOM_OLD, null);
      const asset: Rgba = { data: new Uint8ClampedArray(AW * AH * 4), width: AW, height: AH };
      for (let p = 0; p < AW * AH; p++) if (k >= 0 && t.id[p] === k) asset.data.set([look.data[p * 4], look.data[p * 4 + 1], look.data[p * 4 + 2], 255], p * 4);
      // the sketch's own silhouette (what the AI was given), before the AI's drift: runner.ts cuts the piece out against it
      const sketch = { mask: Uint8Array.from(t.id, (v) => (k >= 0 && v === k ? 1 : 0)), width: AW, height: AH };
      if (real) aiDrift(asset, q.id);
      asset.data.set(matteToSketch(asset, sketch).data);
      // runner.ts: cleaned before it is placed (cleanPiece), to where its sketch has the piece
      const ob = opaqueBox(asset), clean = ob ? cleanPiece(asset, { x0: ob.x0 / AW, y0: ob.y0 / AH, x1: ob.x1 / AW, y1: ob.y1 / AH }) : null;
      if (clean) asset.data.set(clean.data);
      const obj = full.scene.children.find((c) => c.userData.id === q.id);
      const within = aloneOf(q.id);
      // runner.ts: lined up with that whole outline (Guide.alone)
      // runner.ts: the layer algorithm's own pieceLayer (layerAlgorithm.ts): placed on its outline box, lined up with
      // that whole outline (step 4), relit from the library's studio light to the room's own (step 6; only on
      // realistic: the ideal pieces are lit by the room's own light already), its contact shadow (step 5), kept off
      // the pieces in front (step 4). Recolour, the room's light level, sun, finish, 3D shadows and soft edges need
      // WebGL or are colour-only, as before
      const target = exactBox((obj && outlineBox(obj, camera)) || q.box, W, H);
      const kept = pieceLayer({
        src: asset, target, W, H, outline: within, fill: FILLS_PLACE.has(q.category),
        light: real ? { normals: tPhoto.normal, light: roomCam, studio: LIB_LIGHT } : undefined,
        order: { ids: idsOf, id: q.id, isStanding: (id) => standing.some((p) => p.id === id), own: within },
      });
      layers.push(asLayer(q, kept));
      const core = coreBox(asset);
      if (core) placement.push({ id: q.id, name: `${pm.category}:${pm.shape}`, check: checkPlacement({ placed: kept.placed, visible: kept.alpha, shadow: kept.shadow, target, outline: within, src: core, W, H, floorTop }) });
    }
  } else if (method === "built") {
    // runner.ts's buildUp: the empty room, then every piece added back to front by an edit limited to its 3D
    // silhouette (the visible pixels of the whole room's id render), widened; only that region is pasted in, and
    // the piece's layer is what the edit added. The edit is the room with the pieces so far, ray-traced, with
    // AI-like noise (the region redrawn: a different grain per step).
    const grow = Math.max(4, Math.round(W * 0.02));
    const order = [...pieces].sort((a, b) => zOf(a.id) - zOf(b.id));
    const sceneOf = (ids: Set<string>) => {
      const sc = buildScene({ ...onWall, pieces: onWall.pieces.filter((p) => p.category === "rug" || ids.has(p.id)) }, false);
      if (floorM > 0) sc.scene.traverse((o) => { if (o.userData.id === "walls" && o.userData.wall && o.userData.wall !== wall) o.visible = false; });
      keepInFrame(sc.scene, camera, wallLength(m, wall) / 2);
      return sc.scene;
    };
    let before = plate;
    const inSoFar = new Set<string>();
    order.forEach((q, k) => {
      inSoFar.add(q.id);
      const t = trace(sceneOf(inSoFar), camera, W, H);
      const raw = paint(t, W, H, ROOM_OLD, shadeBy(t, pieces.filter((o) => inSoFar.has(o.id))));
      for (let p = 0; p < W * H; p++) { const x = p % W, y = (p - x) / W; for (let c = 0; c < 3; c++) raw.data[p * 4 + c] += noise(x + 31 * (k + 1) + c * 5, y + 17 * (k + 1)) * 10; }
      const region = morph(q.vis, W, all, grow, true);
      const after = pasteRegion(before, raw, region);
      const cut = comp.items.find((it) => it.key === q.id)?.cutPadding ?? 0.28;
      const core = pxBox(q.box, W, H, 0.03), area = pxBox(q.box, W, H, cut + 0.4);
      const ad = addedByEdit(before, after, region, area);
      // runner.ts: kept off the pieces in front of it, as the 3D room's id render shows them, inside its whole outline
      const made = proPiece(after, before, ad, core, area);
      const L = asLayer(q, q.category === "rug" ? made : keepOffOthers(made, idsOf, q.id, (id) => standing.some((p) => p.id === id), aloneOf(q.id)));
      layers.push(L);
      before = after;
    });
  } else for (const q of pieces) {
    const core = pxBox(q.box, W, H, 0.03), area = pxBox(q.box, W, H, 0.68);
    const others = new Float32Array(W * H);
    for (const o of pieces) if (o !== q) for (let p = 0; p < others.length; p++) if (o.blob[p] > others[p]) others[p] = o.blob[p];
    // the app's own rule (runner.ts → notPieceMask); the wall here is the true wall (runner.ts finds it by colour)
    const notPiece = notPieceMask(photo, plate, q.blob, area, wallTruth, { surface, standingOthers: others, anyPiece });
    layers.push(asLayer(q, proPiece(photo, plate, q.blob, core, area, others, notPiece)));
  }
  layers.sort((a, b) => a.z - b.z);

  // rebuilt in the new room colour, in drawing order
  let rebuilt: Rgba = plateNew;
  for (const l of layers) rebuilt = drawPro(rebuilt, { shadow: { data: shadowRgba(l.shadow), width: W, height: H }, colour: l.colour });

  // measuring
  const truthOwner = new Int16Array(W * H).fill(-1), owner = new Int16Array(W * H).fill(-1), cover = new Uint8Array(W * H);
  layers.forEach((l, i) => { for (let p = 0; p < W * H; p++) { if (l.vis[p]) truthOwner[p] = i; if (l.alpha[p]) { owner[p] = i; cover[p]++; } } });
  let piecePx = 0, wrong = 0, alphaPx = 0, onPieces = 0, onRoom = 0, missing = 0, own = 0, union = 0, double = 0, shadowFront = 0, err = 0, errN = 0;
  const worstBy = new Map<string, number>();
  for (let p = 0; p < W * H; p++) {
    if (truthOwner[p] >= 0) piecePx++;
    if ((truthOwner[p] >= 0 || owner[p] >= 0) && truthOwner[p] !== owner[p]) {
      wrong++;
      const who = layers[owner[p] >= 0 ? owner[p] : truthOwner[p]].id;
      worstBy.set(who, (worstBy.get(who) ?? 0) + 1);
    }
    if (cover[p]) union++;
    if (cover[p] > 1) double++;
  }
  layers.forEach((l, i) => {
    const inner = morph(l.vis, W, all, 1, false);
    for (let p = 0; p < W * H; p++) {
      if (l.alpha[p]) {
        alphaPx++;
        if (truthOwner[p] >= 0 && truthOwner[p] !== i) onPieces++;
        else if (truthOwner[p] < 0) onRoom++;
      }
      if (inner[p]) { own++; if (!l.alpha[p]) missing++; }
      // its shadow on a piece standing in front of it
      const t = truthOwner[p];
      if (t >= 0 && t !== i && l.shadow[p] < 235 && layers[t].depth < l.depth - 0.02) shadowFront++;
    }
  });
  let pairs = 0, inverted = 0;
  for (let i = 0; i < layers.length; i++) for (let j = i + 1; j < layers.length; j++) {
    let ov = 0;
    for (let p = 0; p < W * H; p++) if (layers[i].alpha[p] && layers[j].alpha[p]) ov++;
    if (ov < 12 || Math.abs(layers[i].depth - layers[j].depth) < 0.05) continue;
    pairs++;
    // drawn later = on top; the nearer piece must be on top (layers are sorted by z already)
    if (layers[j].depth > layers[i].depth) inverted++;
  }
  const near = new Float32Array(W * H);
  for (const l of layers) { const a = pxBox(l.box, W, H, 0.2); for (let y = a.y0; y < a.y1; y++) for (let x = a.x0; x < a.x1; x++) near[y * W + x] = 1; }
  for (let p = 0; p < W * H; p++) if (near[p]) { errN++; for (let c = 0; c < 3; c++) err += Math.abs(rebuilt.data[p * 4 + c] - truthNew.data[p * 4 + c]) / 3; }

  const pct = (a: number, b: number) => (b ? (100 * a) / b : 0);
  const metrics: Metrics = {
    wrongOwner: pct(wrong, piecePx), orderInversion: pct(inverted, pairs), overlapPieces: pct(onPieces, alphaPx), overlapRoom: pct(onRoom, alphaPx),
    missing: pct(missing, own), doubleCover: pct(double, union), shadowOnFront: pct(shadowFront, piecePx), compositeError: errN ? (100 * err) / errN / 255 : 0,
  };
  const score = scoreOf(metrics);
  const worst = [...worstBy.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, n]) => `${m.pieces.find((p) => p.id === id)?.name ?? id} (${pct(n, piecePx).toFixed(1)}%)`);
  return { room: roomName, wall, pieces: layers.length, metrics, score, worst, ...(lib ? { placement } : {}), image: keepImage ? sideBySide(truthNew, rebuilt, problems(truthOwner, owner, W, H)) : undefined };
}
type PxBox0 = { x0: number; y0: number; x1: number; y1: number };

export const scoreOf = (m: Metrics) => Math.max(0, 100 - (Object.keys(WEIGHTS) as (keyof Metrics)[]).reduce((s, k) => s + WEIGHTS[k] * Math.min(100, m[k]), 0));

function shadowRgba(sh: Uint8ClampedArray) {
  const d = new Uint8ClampedArray(sh.length * 4);
  for (let p = 0; p < sh.length; p++) d.set([sh[p], sh[p], sh[p], 255], p * 4);
  return d;
}
/** Where the layers go wrong: red = shows the wrong piece or the room, yellow = a piece's own pixel missing. */
function problems(truth: Int16Array, owner: Int16Array, W: number, H: number): Rgba {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let p = 0; p < W * H; p++) {
    const c = truth[p] === owner[p] ? (truth[p] >= 0 ? [200, 200, 200] : [245, 245, 245]) : owner[p] < 0 ? [240, 200, 40] : [220, 40, 40];
    d.set([...c, 255], p * 4);
  }
  return { data: d, width: W, height: H };
}
function sideBySide(...imgs: Rgba[]): Rgba {
  const W = imgs[0].width, H = imgs[0].height, gap = 6, out = { data: new Uint8ClampedArray((W * imgs.length + gap * (imgs.length - 1)) * H * 4).fill(255), width: W * imgs.length + gap * (imgs.length - 1), height: H };
  imgs.forEach((im, k) => { for (let y = 0; y < H; y++) out.data.set(im.data.subarray(y * W * 4, (y + 1) * W * 4), (y * out.width + k * (W + gap)) * 4); });
  return out;
}

/** Every room and wall of the benchmark. */
export function runBench(cases: { name: string; state: JourneyState }[], keepImages = false, method: BenchMethod = "taken-apart") {
  const walls: WallResult[] = [];
  for (const c of cases) for (const w of WALLS) { const r = benchWall(c.state, c.name, w, keepImages, method); if (r) walls.push(r); }
  const avg = (k: keyof Metrics) => walls.reduce((s, r) => s + r.metrics[k], 0) / Math.max(1, walls.length);
  const metrics = Object.fromEntries((Object.keys(WEIGHTS) as (keyof Metrics)[]).map((k) => [k, avg(k)])) as Metrics;
  return { score: walls.reduce((s, r) => s + r.score, 0) / Math.max(1, walls.length), metrics, walls };
}
