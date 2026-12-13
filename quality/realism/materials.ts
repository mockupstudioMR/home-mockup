/**
 * Before / after of the material response (library/materials.ts) in a real browser (WebGL), on real product photos
 * (scripts/showroom-demo/wall-sources: a leather and rattan armchair, a moss-panel sideboard, an inlaid cabinet) placed
 * in a room by the app's own layer algorithm (pieceLayer): the empty room, each piece at its 3D outline, relit, its
 * shadows, back to front. Before: as main had it (no materials). After: each part answers the room's light as its
 * material does (the 3D room's material pass), only upholstery would be dyed, the floor bounces onto parts facing down.
 * Open /quality/realism/materials.html?w=1100 on the dev server (npx vite), or run quality/realism/shoot.mjs.
 */
import { buildModel } from "@/journey/showroom3d/model";
import * as scene from "@/journey/showroom3d/scene";
import { photoFinish } from "@/journey/library/compose";
import { LIB_LIGHT } from "@/journey/library/pieceLibrary";
import { MATERIAL_KINDS } from "@/journey/library/materials";
import { drawPro } from "@/journey/wallScenes/proLayers";
import { pieceLayer } from "@/journey/wallScenes/layerAlgorithm";
import { cleanPiece, exactBox } from "@/journey/library/compose";
import { EMPTY, type JourneyState } from "@/journey/state";
import type { PctBox, Rgba } from "@/journey/wallScenes/layers";

const log = (s: string) => { console.log(s); document.getElementById("log")!.textContent += s + "\n"; };
const load = (url: string) => new Promise<HTMLImageElement>((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = url; });
const rgbaOf = (im: HTMLImageElement | HTMLCanvasElement, W: number, H: number): Rgba => { const c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d")!; g.drawImage(im, 0, 0, W, H); return { data: g.getImageData(0, 0, W, H).data, width: W, height: H }; };

const state = {
  ...EMPTY,
  room: { ...EMPTY.room, widthM: 4.6, lengthM: 4.4, ceilingM: 2.6 },
  placements: [{ id: "w1", kind: "windows", n: 1, wall: "D", pos: 35 }],
  layouts: [{ id: "L", name: "L", zones: [], notes: [], items: [
    { label: "Armchair", kind: "chair", x: 6, y: 6, w: 17, h: 17 },
    { label: "Sideboard", kind: "sideboard", x: 30, y: 1, w: 38, h: 10 },
    { label: "Cabinet", kind: "sideboard", x: 76, y: 1, w: 17, h: 10 },
  ] }],
  chosenLayout: 0,
  moodboard: { name: "Materials", feels: [], palette: [{ name: "Limewash", hex: "#E4DCCF", use: "Walls" }, { name: "Oak", hex: "#8A6243", use: "Floor" }] },
} as unknown as JourneyState;
const PHOTOS: Record<string, string> = { Armchair: "chair-cut", Sideboard: "sideboard-moss", Cabinet: "cabinet-inlaid" };

async function main() {
  const W = Number(new URLSearchParams(location.search).get("w") ?? 1100);
  const m = buildModel(state), wall = "A" as const;
  const floorM = Math.max(1.2, scene.floorDepthFor(m, wall)), pitch = (20 * Math.PI) / 180, ext = scene.wallViewExtent(m.room, wall, floorM, pitch);
  const H = Math.round((W * ext.h) / ext.w);
  const full = scene.renderGuide(m, wall, W, H, floorM, pitch), empty = scene.renderGuide(m, wall, W, H, floorM, pitch, true);
  log(`${W}×${H} · normals ${!!full.normals} · materials ${!!full.materials} · light ${full.light?.map((v) => v.toFixed(2))}`);
  const room = photoFinish(rgbaOf(await load(empty.image), W, H));
  const pieces = m.pieces.filter((p) => full.ids!.keys.includes(p.id) && p.category !== "rug").sort((a, b) => a.cz - b.cz);
  const shadows = scene.renderPieceShadows(m, wall, W, H, floorM, pitch, pieces.map((p) => p.id));
  const isStanding = (id: string) => pieces.some((p) => p.id === id);
  const floor = [1, 3, 5].map((i) => parseInt(m.surfaces.floor.slice(i, i + 2), 16)) as [number, number, number];
  const srcs = new Map<string, Rgba>();
  for (const p of pieces) { const im = await load(`/scripts/showroom-demo/wall-sources/${PHOTOS[p.name]}.png`); const raw = rgbaOf(im, im.width, im.height); srcs.set(p.id, cleanPiece(raw) ?? raw); }
  const compose = (withMaterials: boolean) => {
    let photo = room;
    for (const p of pieces) {
      const outline = full.alone?.[p.id];
      const layer = pieceLayer({
        src: srcs.get(p.id)!, target: exactBox((full.outlines?.[p.id] ?? full.boxes[p.id]) as PctBox, W, H), W, H, outline,
        light: { normals: full.normals, light: full.light, studio: LIB_LIGHT, finish: true, ...(withMaterials ? { materials: full.materials, floor } : {}) },
        roomShadows: [shadows.get(p.id)],
        ...(withMaterials ? { othersShadows: [...shadows.entries()].filter(([id]) => id !== p.id).map(([, v]) => v) } : {}),
        order: full.ids ? { ids: full.ids, id: p.id, isStanding, own: outline } : undefined,
        edges: true,
      });
      photo = drawPro(photo, { ...layer, soft: true });
    }
    return photo;
  };
  const before = compose(false), after = compose(true);
  // the material map (debug): each material its own colour
  const pal = [[200, 200, 200], [150, 100, 60], [120, 140, 170], [150, 40, 120], [60, 40, 30], [210, 190, 150], [240, 230, 210], [140, 200, 220], [90, 90, 90]];
  const mat = new ImageData(W, H);
  for (let q = 0; q < W * H; q++) { const k = full.materials?.[q] ?? 255; mat.data.set([...(k < pal.length ? pal[k] : [255, 255, 255]), 255], q * 4); }
  log(`kinds on this wall: ${[...new Set(Array.from(full.materials ?? []))].filter((k) => k < 255).map((k) => MATERIAL_KINDS[k]).join(", ")}`);
  const c = document.getElementById("out") as HTMLCanvasElement, gap = 10;
  c.width = W; c.height = H * 3 + gap * 2;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  g.putImageData(new ImageData(new Uint8ClampedArray(before.data), W, H), 0, 0);
  g.putImageData(new ImageData(new Uint8ClampedArray(after.data), W, H), 0, H + gap);
  g.putImageData(mat, 0, 2 * (H + gap));
  document.title = "done";
}
main().catch((e) => { log("ERROR " + (e as Error).stack); document.title = "done"; });
