/**
 * The 3D render a library piece is made from: one piece of the given type and style alone in a plain room, seen by
 * the library's fixed camera (LIB_CAMERA), turned to the given side, cropped square round it. The AI makes the real
 * piece from it (make-library-piece), in exactly that pose and size. Browser only (WebGL).
 */
import { EMPTY, type JourneyState } from "../state";
import { buildModel, type ShowroomModel } from "../showroom3d/model";
import { LIBRARY } from "../showroom3d/library";
import { LIB_CAMERA, SAMPLE, type LibKey } from "./pieceLibrary";

/** A piece's real size, metres (h: none to keep its type's height). */
export type PieceSize = { w: number; d: number; h?: number | null };

/**
 * A room with only that piece in it, against wall A (or free-standing in front of it), facing the camera. `size`
 * (metres: width, depth, height) draws it at a real product's size instead of the type's typical one.
 */
export function sampleRoom(k: LibKey, size?: PieceSize): { m: ShowroomModel; id: string } {
  const sm = SAMPLE[k.category];
  const free = ["table", "dining", "dchair", "chair", "rug", "bench"].includes(k.category);
  const state = {
    ...EMPTY,
    room: { ...EMPTY.room, widthM: 6, lengthM: 6, ceilingM: 2.6 },
    placements: [],
    layouts: [{ id: "L", name: "L", zones: [], notes: [], items: [{ label: sm.kind, kind: sm.kind, x: 50 - sm.w / 2, y: free ? 7 : 1, w: sm.w, h: sm.h }] }],
    chosenLayout: 0,
    moodboard: { name: "Library", feels: [], palette: [
      { name: "Light grey", hex: "#D9D7D2", use: "Fabric, upholstery, seating" },
      { name: "Oak", hex: "#A88A66", use: "Wood, floor" },
      { name: "White", hex: "#F4F1EC", use: "Walls" },
    ] },
  } as unknown as JourneyState;
  const m = buildModel(state);
  // cushions and trims in the same light grey: the AI makes the whole piece neutral, to be recoloured
  m.surfaces = { ...m.surfaces, accent: "#CFCBC4", seating: "#D9D7D2" };
  const p = m.pieces[0];
  if (p) {
    const shape = LIBRARY[k.category]?.find((x) => x.id === k.shape);
    p.shape = k.shape; if (shape) p.shapeName = shape.name;
    // turned in place: 0 its front to the camera, 90 / 270 a side, 180 its back
    p.rot = (k.view * Math.PI) / 180;
    p.color = "#D9D7D2";
    if (size) {
      // against the wall it keeps its back to it: a deeper piece grows into the room (turned, its width is its depth)
      const across = (k.view === 90 || k.view === 270 ? size.w - p.w : size.d - p.d) / 2;
      if (!free) p.cz += across;
      p.w = size.w; p.d = size.d; if (size.h) p.h = size.h;
    }
  }
  return { m, id: p?.id ?? "" };
}

/** The square crop round a piece's box (% of a W × H render), and the piece's box inside it (0–1 of the crop). */
function cropOf(b: [number, number, number, number], W: number, H: number) {
  const bx0 = (b[0] / 100) * W, by0 = (b[1] / 100) * H, bw = (b[2] / 100) * W, bh = (b[3] / 100) * H;
  const side = Math.min(Math.max(W, H), Math.max(bw, bh) * 1.3);
  const sx = Math.max(0, Math.min(W - side, bx0 + bw / 2 - side / 2)), sy = Math.max(0, Math.min(H - side, by0 + bh / 2 - side / 2));
  return { side, sx, sy, box: { x0: (bx0 - sx) / side, y0: (by0 - sy) / side, x1: (bx0 + bw - sx) / side, y1: (by0 + bh - sy) / side } };
}
const REF_W = 1536, REF_H = 1024;

/** The render, cropped square round the piece (with a margin), as a PNG data URL of `size` px. */
export async function renderReference(k: LibKey, size = 1024, piece?: PieceSize): Promise<{ image: string; box: { x0: number; y0: number; x1: number; y1: number } }> {
  const { renderGuide } = await import("../showroom3d/scene");
  const { m, id } = sampleRoom(k, piece);
  const W = REF_W, H = REF_H;
  const g = renderGuide(m, "A", W, H, LIB_CAMERA.floorM, (LIB_CAMERA.pitchDeg * Math.PI) / 180);
  const b = g.boxes[id];
  if (!b) throw new Error("This piece could not be drawn.");
  const { side, sx, sy, box } = cropOf(b, W, H);
  const im = await new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error("The render could not be read.")); i.src = g.image; });
  const c = document.createElement("canvas"); c.width = size; c.height = size;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#EEEAE4"; ctx.fillRect(0, 0, size, size);
  ctx.drawImage(im, sx, sy, Math.min(side, W - sx), Math.min(side, H - sy), 0, 0, (Math.min(side, W - sx) / side) * size, (Math.min(side, H - sy) / side) * size);
  return { image: c.toDataURL("image/png"), box: { x0: Math.round(box.x0 * size), y0: Math.round(box.y0 * size), x1: Math.round(box.x1 * size), y1: Math.round(box.y1 * size) } };
}

const silhouettes = new Map<string, Promise<{ mask: Uint8Array; width: number; height: number } | null>>();
/**
 * The sketch's own silhouette in the library picture's square (`size` × `size`, 1 = the piece): what the AI was asked
 * to make real, pixel for pixel. The piece is cut out against it (compose.ts matteToSketch). Null without WebGL.
 */
export function referenceSilhouette(k: LibKey, piece?: PieceSize, size = 512) {
  const key = JSON.stringify([k, piece ?? null, size]);
  let p = silhouettes.get(key) as Promise<{ mask: Uint8Array; width: number; height: number } | null> | undefined;
  if (!p) {
    p = (async () => {
      try {
        const { renderGuide } = await import("../showroom3d/scene");
        const { m, id } = sampleRoom(k, piece);
        const g = renderGuide(m, "A", REF_W, REF_H, LIB_CAMERA.floorM, (LIB_CAMERA.pitchDeg * Math.PI) / 180);
        const b = g.boxes[id], alone = g.alone?.[id];
        if (!b || !alone) return null;
        const { side, sx, sy } = cropOf(b, REF_W, REF_H);
        const mask = new Uint8Array(size * size);
        for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
          const gx = Math.floor(sx + ((x + 0.5) / size) * side), gy = Math.floor(sy + ((y + 0.5) / size) * side);
          if (gx >= 0 && gy >= 0 && gx < REF_W && gy < REF_H && alone[gy * REF_W + gx]) mask[y * size + x] = 1;
        }
        return { mask, width: size, height: size };
      } catch {
        return null;
      }
    })();
    silhouettes.set(key, p);
  }
  return p;
}

const boxes = new Map<string, Promise<{ x0: number; y0: number; x1: number; y1: number } | null>>();
/**
 * Where the piece stands in its sketch (0–1 of the square picture), so where the AI's piece must be: the picture
 * is made to line up with the sketch. Anything the AI drew outside it (floor, a shadow pool, a rug, a second piece)
 * isn't the piece. Null when it can't be drawn (no WebGL). Remembered per piece and size.
 */
export function referenceBox(k: LibKey, piece?: PieceSize) {
  const key = JSON.stringify([k, piece ?? null]);
  let p = boxes.get(key);
  if (!p) {
    p = (async () => {
      try {
        const { guideBoxes } = await import("../showroom3d/scene");
        const { m, id } = sampleRoom(k, piece);
        // the boxes renderGuide would give, without drawing (no WebGL: milliseconds, not a second per style)
        const boxes = guideBoxes(m, "A", REF_W, REF_H, LIB_CAMERA.floorM, (LIB_CAMERA.pitchDeg * Math.PI) / 180);
        return boxes[id] ? cropOf(boxes[id] as [number, number, number, number], REF_W, REF_H).box : null;
      } catch {
        return null;
      }
    })();
    boxes.set(key, p);
  }
  return p;
}

/** The sketch a library door or window is made from: the 3D room's door or window alone, straight on (scene.ts). */
export async function renderOpeningReference(kind: "door" | "window"): Promise<string> {
  const { openingSketch } = await import("../showroom3d/scene");
  const { m } = sampleRoom({ category: "sofa", shape: "straight", view: 0 });
  return openingSketch(m, kind);
}
