/**
 * Before / after of Phase B's fabrics (library/materials.ts dyeMaterial, materialDetail) in a real browser, on Monica's
 * room (the benchmark's "terracotta" room). The library's AI pictures aren't reachable here, so the 3D room's own
 * pieces drawn in light grey (as the library photographs them) stand in for them: each cut out by its outline, dyed
 * in the palette and placed by the app's own pieceLayer. Before: one dye at every brightness (recolour), no texture.
 * After: dyed as each fabric looks, its real texture (CC0 scans, public/materials) at its real size.
 * Open /quality/realism/fabrics.html?w=1400 on the dev server, or shoot.mjs fabrics.
 */
import { buildModel } from "@/journey/showroom3d/model";
import * as scene from "@/journey/showroom3d/scene";
import { exactBox, photoFinish } from "@/journey/library/compose";
import { LIB_LIGHT } from "@/journey/library/pieceLibrary";
import { loadDetailMaps } from "@/journey/library/materials";
import { RECOLOURED } from "@/journey/library/compose";
import { drawPro } from "@/journey/wallScenes/proLayers";
import { pieceLayer } from "@/journey/wallScenes/layerAlgorithm";
import type { JourneyState } from "@/journey/state";
import type { PctBox, Rgba } from "@/journey/wallScenes/layers";
import { CASES } from "../cases";

const log = (s: string) => { console.log(s); document.getElementById("log")!.textContent += s + "\n"; };
const load = (url: string) => new Promise<HTMLImageElement>((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = url; });
const rgbaOf = (im: HTMLImageElement, W: number, H: number): Rgba => { const c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d")!; g.drawImage(im, 0, 0, W, H); return { data: g.getImageData(0, 0, W, H).data, width: W, height: H }; };

async function main() {
  const W = Number(new URLSearchParams(location.search).get("w") ?? 1400);
  const state = CASES.find((c) => c.name === "terracotta")!.state as JourneyState;
  const m = buildModel({ ...state, placements: [...(state.placements as unknown[]), { id: "w1", kind: "windows", n: 1, wall: "D", pos: 40 }] } as unknown as JourneyState);
  // the room's velvet sofa, bouclé chairs, jute rug (the words a person would give them)
  for (const p of m.pieces) { if (p.category === "sofa") p.fabric = "velvet"; if (p.category === "chair") p.fabric = "boucle"; }
  const wall = "A" as const, floorM = Math.max(1.2, scene.floorDepthFor(m, wall)), pitch = (20 * Math.PI) / 180, ext = scene.wallViewExtent(m.room, wall, floorM, pitch);
  const H = Math.round((W * ext.h) / ext.w);
  const full = scene.renderGuide(m, wall, W, H, floorM, pitch), empty = scene.renderGuide(m, wall, W, H, floorM, pitch, true);
  // the library's way of photographing: every piece light grey
  const grey = buildModel({ ...state, placements: [...(state.placements as unknown[]), { id: "w1", kind: "windows", n: 1, wall: "D", pos: 40 }] } as unknown as JourneyState);
  for (const p of grey.pieces) { p.color = "#C9C6C1"; if (p.category === "sofa") p.fabric = "velvet"; if (p.category === "chair") p.fabric = "boucle"; }
  // ?mismatch=1: the library's pictures are other pieces of the kind than the room's 3D sketches (as on Monica's wall:
  // a modular sofa on a curved sketch, a wingback on a tub chair's): the 3D room must not draw its sketch onto them
  if (new URLSearchParams(location.search).get("mismatch")) for (const p of grey.pieces) { if (p.category === "sofa") p.shape = "modular"; if (p.category === "chair") p.shape = "wing"; }
  const greyGuide = scene.renderGuide(grey, wall, W, H, floorM, pitch);
  const greyPx = rgbaOf(await load(greyGuide.image), W, H);
  const room = photoFinish(rgbaOf(await load(empty.image), W, H));
  const pieces = m.pieces.filter((p) => full.ids!.keys.includes(p.id)).sort((a, b) => (a.category === "rug" ? -1 : 0) - (b.category === "rug" ? -1 : 0) || a.cz - b.cz);
  const shadows = scene.renderPieceShadows(m, wall, W, H, floorM, pitch, pieces.filter((p) => p.category !== "rug").map((p) => p.id));
  const isStanding = (id: string) => pieces.some((p) => p.id === id && p.category !== "rug");
  const detail = await loadDetailMaps((f) => `/public/${f}`.replace("/public/", "/"));
  log(`${W}×${H} · detail maps: ${Object.keys(detail).join(", ")} · positions ${!!full.positions}`);
  const compose = (after: boolean) => {
    let photo = room;
    for (const p of pieces) {
      // the library picture: the grey render, this piece's own pixels only (its whole outline where it shows)
      const own = full.alone?.[p.id];
      const src: Rgba = { data: new Uint8ClampedArray(W * H * 4), width: W, height: H };
      for (let q = 0; q < W * H; q++) { const k = greyGuide.ids!.data[q]; if (k && greyGuide.ids!.keys[k - 1] === p.id) src.data.set([greyPx.data[q * 4], greyPx.data[q * 4 + 1], greyPx.data[q * 4 + 2], 255], q * 4); }
      const flat = p.category === "rug";
      const layer = pieceLayer({
        src, target: exactBox((full.outlines?.[p.id] ?? full.boxes[p.id]) as PctBox, W, H), W, H, outline: own, flat,
        colourTo: RECOLOURED.has(p.category) ? p.color : null,
        light: { normals: full.normals, light: full.light, studio: LIB_LIGHT, finish: true, ...(after ? { materials: full.materials, positions: full.positions, detail, floor: [90, 58, 38] as const } : {}) },
        roomShadows: [shadows.get(p.id)],
        order: full.ids && !flat ? { ids: full.ids, id: p.id, isStanding, own } : undefined,
        edges: true,
      });
      photo = drawPro(photo, { ...layer, soft: true });
    }
    return photo;
  };
  const b = compose(false), a = compose(true), gap = 10;
  const c = document.getElementById("out") as HTMLCanvasElement;
  c.width = W; c.height = H * 2 + gap;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  g.putImageData(new ImageData(new Uint8ClampedArray(b.data), W, H), 0, 0);
  g.putImageData(new ImageData(new Uint8ClampedArray(a.data), W, H), 0, H + gap);
  document.title = "done";
}
main().catch((e) => { log("ERROR " + (e as Error).stack); document.title = "done"; });
