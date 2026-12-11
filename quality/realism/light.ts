/**
 * Before / after of the light changes (phase 2) on the reference room, in a real browser (WebGL): the 3D room's own
 * drawing stands in for the library's pictures (none are reachable here), composed exactly as library walls are
 * (empty room, then each piece as shadow image + piece on black, back to front, photo finish). Before: main's
 * scene.ts (sceneBefore.ts: one key-light shadow, no sun, no occlusion), hard edges. After: the sun through the
 * window, ambient occlusion, soft edges, the exposure for the sun. First write the "before" scene (not kept in git):
 *   git show 8f0d0a2:src/journey/showroom3d/scene.ts | sed 's#"\.\./state"#"@/journey/state"#; s#"\./model"#"@/journey/showroom3d/model"#' > quality/realism/sceneBefore.ts
 * then open /quality/realism/light.html?w=900&pos=85 on the dev server (pos: where the window is along the left wall).
 */
import { CASES } from "../cases";
import { buildModel } from "@/journey/showroom3d/model";
import * as now from "@/journey/showroom3d/scene";
import * as before from "./sceneBefore";
import { castShadow, featherEdge, photoFinish, withRoomShadow } from "@/journey/library/compose";
import { drawPro } from "@/journey/wallScenes/proLayers";
import { floorReflection, shadeBySurface } from "@/journey/library/materials";
import { PIECE_SUN, SUN_EXPOSURE, exposed, inSun } from "@/journey/wallScenes/roomFrom3D";
import type { Rgba } from "@/journey/wallScenes/layers";
import type { JourneyState } from "@/journey/state";

const log = (s: string) => { console.log(s); document.getElementById("log")!.textContent += s + "\n"; };
const pixels = (url: string, W: number, H: number) => new Promise<Rgba>((ok) => {
  const im = new Image(); im.onload = () => { const c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d")!; g.drawImage(im, 0, 0, W, H); const d = g.getImageData(0, 0, W, H); ok({ data: d.data, width: W, height: H }); }; im.src = url;
});

async function main() {
  const params = new URLSearchParams(location.search);
  const ref = CASES.find((c) => c.name === "reference")!;
  // the reference photo's light: a window on the left wall (D), the sun coming in from there
  const state = { ...ref.state, placements: [...(ref.state.placements as unknown[]), ...(params.get("window") === "0" ? [] : [{ id: "w1", kind: "windows", n: 1, wall: params.get("wall") ?? "D", pos: Number(params.get("pos") ?? 35) }])] } as unknown as JourneyState;
  const m = buildModel(state);
  const wall = "A" as const;
  const floorM = Math.max(1.2, now.floorDepthFor(m, wall)), pitch = now.pitchFor(m, wall), ext = now.wallViewExtent(m.room, wall, floorM, pitch);
  const W = Number(params.get("w") ?? 1200), H = Math.round((W * ext.h) / ext.w);
  const t0 = performance.now();
  const full = now.renderGuide(m, wall, W, H, floorM, pitch), empty = now.renderGuide(m, wall, W, H, floorM, pitch, true);
  const fullPx = await pixels(full.image, W, H), emptyPx = await pixels(empty.image, W, H);
  const pieces = m.pieces.filter((p) => full.ids!.keys.includes(p.id));
  const standing = pieces.filter((p) => p.category !== "rug").map((p) => p.id);
  // back to front: rugs first, then by depth (farther from the camera first; the camera looks at wall A from +z)
  const order = [...pieces].sort((a, b) => (a.category === "rug" ? -1 : 0) - (b.category === "rug" ? -1 : 0) || a.cz - b.cz);
  const t1 = performance.now();
  const shB = before.renderPieceShadows(m, wall, W, H, floorM, pitch, standing);
  const t2 = performance.now();
  const shA = now.renderPieceShadows(m, wall, W, H, floorM, pitch, standing);
  const t3 = performance.now();
  const sun = now.renderSunPass(m, wall, W, H, floorM, pitch, standing);
  const surf = now.renderSurfacePass(m, wall, W, H, floorM, pitch), mainLight = now.roomLightDir(m, wall, floorM, pitch);
  log(`main light ${mainLight.from} ${mainLight.dir.map((v) => v.toFixed(2)).join(",")}`);
  const t4 = performance.now();
  log(`${W}×${H} · guides ${Math.round(t1 - t0)} ms · shadows before ${Math.round(t2 - t1)} ms, after ${Math.round(t3 - t2)} ms · sun ${Math.round(t4 - t3)} ms · sun max ${Math.max(...sun.room.filter((_, i) => i % 97 === 0)).toFixed(2)} · in sun ${(100 * sun.room.filter((v) => v > 0.2).length / sun.room.length).toFixed(1)}%`);
  const ids = full.ids!, idOf = (p: number) => (ids.data[p] ? ids.keys[ids.data[p] - 1] : "");
  const eids = empty.ids!, eid = (p: number) => (eids.data[p] ? eids.keys[eids.data[p] - 1] : "");
  const wallM = new Float32Array(W * H).map((_, p) => (eid(p) === "walls" ? 1 : 0)), floorMk = new Float32Array(W * H).map((_, p) => (eid(p) === "floor" ? 1 : 0));

  const compose = (after: boolean) => {
    let room: Rgba = emptyPx;
    if (after && sun.room.some((v) => v > 0.2)) room = inSun(exposed(room, SUN_EXPOSURE), sun.room, [wallM, floorMk]);
    let photo = photoFinish(room);
    for (const p of order) {
      const alpha = new Float32Array(W * H).map((_, q) => (idOf(q) === p.id ? 1 : 0));
      const colour: Rgba = { data: new Uint8ClampedArray(W * H * 4), width: W, height: H };
      for (let q = 0; q < W * H; q++) { colour.data[q * 4 + 3] = 255; if (alpha[q]) for (let c = 0; c < 3; c++) colour.data[q * 4 + c] = fullPx.data[q * 4 + c] * (after && sun.room.some((v) => v > 0.2) ? SUN_EXPOSURE : 1); }
      const kind = p.category === "rug" ? "flat" : "standing";
      const own = full.alone?.[p.id];
      let shadow = withRoomShadow(castShadow(alpha, W, H, kind), (after ? shA : shB).get(p.id), own);
      if (after) shadow = withRoomShadow(shadow, sun.pieces.get(p.id), own);
      // its shadow never on another standing piece (keepOffOthers)
      for (let q = 0; q < W * H; q++) { const k = idOf(q); if (k && k !== p.id && standing.includes(k) && !alpha[q]) shadow.data[q * 4] = shadow.data[q * 4 + 1] = shadow.data[q * 4 + 2] = 255; }
      const sunny = after && sun.room.some((v) => v > 0.2);
      const mine = (q: number) => idOf(q) === p.id;
      const bySurface = after && kind === "standing" && params.get("materials") !== "0" ? shadeBySurface(colour, alpha, surf, mine, mainLight.dir) : colour;
      const shone = !sunny ? bySurface : kind === "flat" ? inSun(bySurface, sun.room, [alpha]) : inSun(bySurface, sun.onPieces, [alpha], PIECE_SUN);
      let layer = { alpha, colour: photoFinish(shone, alpha), shadow, soft: false };
      if (after) layer = { ...featherEdge(layer, (q) => { const k = idOf(q); return !!k && k !== p.id && standing.includes(k); }), soft: true };
      if (after && kind === "standing") layer = { ...layer, colour: floorReflection(layer.colour, layer.alpha, (q) => idOf(q) === "floor", 0.1) };
      photo = drawPro(photo, layer);
    }
    return photo;
  };
  const b = compose(false), a = compose(true), gap = 10;
  // the light alone (debug): every piece's shadows and occlusion multiplied (grey), the sun patch (yellow)
  const dbg = new ImageData(W, H);
  for (let q = 0; q < W * H; q++) {
    let v = 1; for (const id of standing) v *= (shA.get(id)?.[q] ?? 255) / 255 * (sun.pieces.get(id)?.[q] ?? 255) / 255;
    const s = sun.room[q], base = 200 * v;
    dbg.data.set([Math.min(255, base + 55 * s), Math.min(255, base + 45 * s), base * (1 - 0.6 * s), 255], q * 4);
  }
  const c = document.getElementById("out") as HTMLCanvasElement;
  c.width = W; c.height = H * 3 + gap * 2;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
  g.putImageData(new ImageData(new Uint8ClampedArray(b.data), W, H), 0, 0);
  g.putImageData(new ImageData(new Uint8ClampedArray(a.data), W, H), 0, H + gap);
  g.putImageData(dbg, 0, 2 * (H + gap));
  document.title = "done";
}
main().catch((e) => { log("ERROR " + (e as Error).stack); document.title = "done"; });
