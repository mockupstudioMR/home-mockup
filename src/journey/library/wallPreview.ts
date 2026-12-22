/**
 * A library piece as a wall shows it, for Admin › Piece library: the same steps a library wall runs on it (runner.ts
 * fromTheLibrary), not just the picture cleaned on black. Cut out against the sketch it was made from
 * (matteToSketch), cleaned (cleanPiece), placed on its outline in a room (step 4, lined up with its 3D outline),
 * dyed only where it is upholstery (step 2), relit by the room's light (step 6), its contact shadow (step 5), its
 * glass made see-through and soft edges (step 4), and drawn over the empty room in the "pro-soft" way
 * (room · shadow + colour). The room has a mid-grey floor and a blue-grey wall, unlike the library's studio, so a
 * backdrop or floor the AI left in the picture (round the piece, under it, through its glass) shows here as it
 * would on a wall. Browser only (WebGL).
 */
import { pieceLayer } from "../wallScenes/layerAlgorithm";
import type { Rgba } from "../wallScenes/layers";
import { FILLS_PLACE, RECOLOURED, cleanPiece, exactBox, matteToSketch } from "./compose";
import { LIB_CAMERA, LIB_LIGHT, type LibKey } from "./pieceLibrary";
import { referenceBox, referenceSilhouette, sampleRoom } from "./reference";

/** The room the preview stands the piece in: unlike the studio the library pieces are made in. */
export const PREVIEW_ROOM = { floor: "#77726C", wall: "#9DA7B3" };

async function rgbaOf(src: string): Promise<Rgba> {
  const img = await new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => ok(i); i.onerror = () => no(new Error("The piece's picture could not be loaded.")); i.src = src; });
  const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight;
  const g = c.getContext("2d", { willReadFrequently: true })!; g.drawImage(img, 0, 0);
  return { data: g.getImageData(0, 0, c.width, c.height).data, width: c.width, height: c.height };
}

/** The empty room under the piece and the piece's layer, drawn together as a wall draws them (pro-soft). */
export function drawSoft(room: Rgba, layer: { colour: Rgba; shadow: Rgba }): Rgba {
  const out: Rgba = { data: new Uint8ClampedArray(room.data.length), width: room.width, height: room.height };
  for (let i = 0; i < out.data.length; i += 4) {
    for (let c = 0; c < 3; c++) out.data[i + c] = Math.min(255, (room.data[i + c] * layer.shadow.data[i + c]) / 255 + layer.colour.data[i + c]);
    out.data[i + 3] = 255;
  }
  return out;
}

/**
 * The piece as walls show it, once for each of `colours` (upholstery only; null keeps its own), cropped round it: PNG
 * data URLs. Empty when it can't be drawn (no WebGL, or no piece left in the picture).
 */
export async function wallPreviews(k: LibKey, pieceUrl: string, colours: (string | null)[] = [null], W = 768, H = 512): Promise<string[]> {
  const { renderGuide } = await import("../showroom3d/scene");
  const { m, id } = sampleRoom(k);
  m.surfaces = { ...m.surfaces, floor: PREVIEW_ROOM.floor, wall: PREVIEW_ROOM.wall };
  const pitch = (LIB_CAMERA.pitchDeg * Math.PI) / 180;
  const g = renderGuide(m, "A", W, H, LIB_CAMERA.floorM, pitch);
  const empty = renderGuide(m, "A", W, H, LIB_CAMERA.floorM, pitch, true);
  const outline = (g.outlines?.[id] ?? g.boxes[id]) as [number, number, number, number] | undefined;
  if (!outline) return [];
  // runner.ts: cut out against the sketch it was made from, then cleaned to where its sketch has the piece
  const [raw, sil, expect] = await Promise.all([rgbaOf(pieceUrl), referenceSilhouette(k), referenceBox(k)]);
  const src = cleanPiece(sil ? matteToSketch(raw, sil) : raw, expect);
  if (!src) return [];
  const piece = m.pieces.find((p) => p.id === id);
  const room0 = await rgbaOf(empty.image);
  const room = room0.width === W && room0.height === H ? room0 : scaled(room0, W, H);
  const [bx, by, bw, bh] = outline;
  const x0 = (bx / 100) * W, y0 = (by / 100) * H, w = (bw / 100) * W, h = (bh / 100) * H;
  // cropped round the piece with a margin (its shadow and the room round it show)
  const side = Math.min(Math.max(W, H), Math.max(w, h) * 1.35), cx = Math.max(0, Math.min(W - side, x0 + w / 2 - side / 2)), cy = Math.max(0, Math.min(H - side, y0 + h / 2 - side / 2));
  return colours.map((colour) => {
    const layer = pieceLayer({
      src, target: exactBox(outline, W, H), W, H, outline: g.alone?.[id],
      fill: !!piece && FILLS_PLACE.has(piece.category),
      colourTo: colour && piece && RECOLOURED.has(piece.category) ? colour : null,
      light: { normals: g.normals, light: g.light, materials: g.materials, studio: LIB_LIGHT },
      order: g.ids ? { ids: g.ids, id, isStanding: (x) => x === id } : undefined,
      edges: true,
    });
    const drawn = drawSoft(room, layer);
    const full = document.createElement("canvas"); full.width = W; full.height = H;
    full.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(drawn.data), W, H), 0, 0);
    const c = document.createElement("canvas"); c.width = 512; c.height = 512;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = PREVIEW_ROOM.wall; ctx.fillRect(0, 0, 512, 512);
    ctx.drawImage(full, cx, cy, Math.min(side, W - cx), Math.min(side, H - cy), 0, 0, (Math.min(side, W - cx) / side) * 512, (Math.min(side, H - cy) / side) * 512);
    return c.toDataURL("image/png");
  });
}

let queue: Promise<unknown> = Promise.resolve();
/** wallPreviews one piece at a time (each draws the room twice in WebGL): a page of cards doesn't stall the browser. */
export function queuedWallPreviews(k: LibKey, pieceUrl: string, colours: (string | null)[]): Promise<string[]> {
  const run = queue.then(() => wallPreviews(k, pieceUrl, colours));
  queue = run.catch(() => undefined);
  return run;
}

function scaled(img: Rgba, W: number, H: number): Rgba {
  const a = document.createElement("canvas"); a.width = img.width; a.height = img.height;
  a.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  const b = document.createElement("canvas"); b.width = W; b.height = H;
  const g = b.getContext("2d", { willReadFrequently: true })!; g.drawImage(a, 0, 0, W, H);
  return { data: g.getImageData(0, 0, W, H).data, width: W, height: H };
}
