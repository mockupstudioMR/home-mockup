/**
 * The layer algorithm step by step on the reference room (wall A), as the app runs it for a library wall, with the
 * benchmark's ray-traced 3D room standing in for WebGL. Writes one picture per step and the layers' facts to
 * quality/algorithm/out/ (then `python3 quality/algorithm/sheet.py` lays them out with their titles).
 * Run: npx vitest run -c quality/algorithm/vitest.config.ts
 */
import { it } from "vitest";
import * as THREE from "three";
import { mkdirSync, writeFileSync } from "node:fs";
import { buildModel, seenOn, type ShowroomModel } from "@/journey/showroom3d/model";
import { buildScene, elevationCamera, floorDepthFor, keepInFrame, lightOf, lightWordsFor, outlineBox, wallViewExtent } from "@/journey/showroom3d/scene";
import { isCustomLight, lightLevel, lightTint } from "@/journey/showroom3d/roomLight";
import { canvasFor, composeWall, wallLength } from "@/journey/wallScenes/composition";
import { drawPro } from "@/journey/wallScenes/proLayers";
import { castShadow, cleanPiece, exactBox, opaqueBox, RECOLOURED } from "@/journey/library/compose";
import { LIB_CAMERA, LIB_LIGHT, keyFor } from "@/journey/library/pieceLibrary";
import { sampleRoom } from "@/journey/library/reference";
import { pieceLayer, step2Material, step4Order, step4Scale, type Layer } from "@/journey/wallScenes/layerAlgorithm";
import { layerFacts } from "@/journey/wallScenes/layerFacts";
import type { Rgba } from "@/journey/wallScenes/layers";
import type { JourneyState } from "@/journey/state";
import { CASES } from "../cases";
import { aiDrift, paint, ROOM_OLD, STUDIO_LIGHT, trace, type Trace } from "../layerBench";
import { encodePng } from "../png";

const OUT = "quality/algorithm/out";
const wall = "A" as const;
const white = (W: number, H: number): Rgba => ({ data: new Uint8ClampedArray(W * H * 4).fill(255), width: W, height: H });
// the room in its own colours (the 3D room's wall and floor), not the benchmark's test colours
const hexRgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
/** The empty room lit by the room's light (step 1): the sky's fill everywhere, the sun in its colour where it falls. */
function litRoom(t: Trace, W: number, H: number, room: typeof ROOM_OLD, L: readonly number[], fill: number, strength: number, tint: readonly number[]): Rgba {
  const img = paint({ ...t, light: new Float32Array(t.light.length).fill(1) }, W, H, room, null);
  for (let p = 0; p < W * H; p++) {
    if (t.id[p] < 0) continue;
    const d = Math.max(0, t.normal[p * 3] * L[0] + t.normal[p * 3 + 1] * L[1] + t.normal[p * 3 + 2] * L[2]);
    for (let c = 0; c < 3; c++) img.data[p * 4 + c] *= 0.62 * fill + 0.38 * strength * d * tint[c];
  }
  return img;
}
/** Each layer's piece pasted as it is (a material on its own, on white). */
const paste = (under: Rgba, l: Layer): Rgba => { const o = { ...under, data: new Uint8ClampedArray(under.data) }; for (let p = 0; p < l.alpha.length; p++) if (l.alpha[p] >= 0.5) o.data.set(l.colour.data.subarray(p * 4, p * 4 + 3), p * 4); return o; };

function run(state: JourneyState, tag: string) {
  const m: ShowroomModel = buildModel(state);
  const room = { wall: hexRgb(m.surfaces.wall), floor: hexRgb(m.surfaces.floor) };
  const floorM = Math.max(1.2, floorDepthFor(m, wall)), pitch = (LIB_CAMERA.pitchDeg * Math.PI) / 180;
  const ext = wallViewExtent(m.room, wall, floorM, pitch);
  const W = 640, H = Math.round((W * ext.h) / ext.w);
  const onWall: ShowroomModel = { ...m, openings: m.openings.filter((o) => o.wall === wall), pieces: m.pieces.filter((p) => seenOn(p, wall)), extras: [] };
  const standing = onWall.pieces.filter((p) => p.category !== "rug");
  const camera = elevationCamera(m.room, wall, W / H, floorM, pitch);
  const hideOthers = (sc: THREE.Scene) => sc.traverse((o) => { if (o.userData.id === "walls" && o.userData.wall && o.userData.wall !== wall) o.visible = false; });
  const full = buildScene(onWall, false), empty = buildScene({ ...onWall, pieces: onWall.pieces.filter((p) => p.category === "rug") }, false);
  hideOthers(full.scene); hideOthers(empty.scene);
  keepInFrame(full.scene, camera, wallLength(m, wall) / 2);
  camera.updateMatrixWorld(true);
  // step 1: the room and its light (the 3D room's sun, as the person configured it)
  const roomL = new THREE.Vector3().subVectors(full.sun.position, full.sun.target.position).normalize();
  const rc = roomL.clone().transformDirection(camera.matrixWorldInverse), roomCam = [rc.x, rc.y, rc.z] as const;
  const tPhoto = trace(full.scene, camera, W, H, roomL), tPlate = trace(empty.scene, camera, W, H, roomL);
  // as the app: the usual daylight keeps its look (no tint, level 1); a configured light brings its colour and level
  const L = lightOf(m), custom = isCustomLight(m.light), tint = custom ? lightTint(L) : ([1, 1, 1] as const), level = custom ? lightLevel(L) : 1;
  const plate = litRoom(tPlate, W, H, room as typeof ROOM_OLD, roomCam, L.fill, L.strength, tint);
  writeFileSync(`${OUT}/${tag}-1-room.png`, encodePng(plate));

  const ids = { data: Uint16Array.from(tPhoto.id, (v) => v + 1), keys: tPhoto.ids };
  const comp = composeWall(m, wall, {}, canvasFor(Math.round(wallLength(m, wall) * 100), Math.round(m.room.h * 100)), []);
  const zOf = (id: string) => comp.items.find((it) => it.key === id)?.zOrder ?? 10;
  const isStanding = (id: string) => standing.some((p) => p.id === id);
  const facts: unknown[] = [];
  type Done = { z: number; material: Layer; assembled: Layer; shadowed: Layer; final: Layer };
  const done: Done[] = [];
  for (const pm of standing) {
    const obj = full.scene.children.find((c) => c.userData.id === pm.id);
    const box = obj && outlineBox(obj, camera);
    if (!box) continue;
    // step 2: the library's piece (as the AI makes it: studio light, drift), its upholstery in the person's colour
    const sample = sampleRoom(keyFor(pm, wall));
    const sCam = elevationCamera(sample.m.room, "A", 1.5, LIB_CAMERA.floorM, pitch);
    const sScene = buildScene(sample.m, false).scene;
    sScene.traverse((o) => { if (o.userData.id === "walls" && o.userData.wall && o.userData.wall !== "A") o.visible = false; });
    sCam.updateMatrixWorld(true);
    const AW = 540, AH = 360, t = trace(sScene, sCam, AW, AH, STUDIO_LIGHT.clone().transformDirection(sCam.matrixWorld)), k = t.ids.indexOf(sample.id);
    const grey = paint({ ...t, ids: t.ids.map((x, i) => (i === k ? "grey-piece" : x)) }, AW, AH, ROOM_OLD, null);
    const asset: Rgba = { data: new Uint8ClampedArray(AW * AH * 4), width: AW, height: AH };
    // a library piece is photographed in neutral light grey (its colour comes from step 2)
    for (let p = 0; p < AW * AH; p++) if (k >= 0 && t.id[p] === k) { const l = grey.data[p * 4] * 0.3 + grey.data[p * 4 + 1] * 0.59 + grey.data[p * 4 + 2] * 0.11; const v = RECOLOURED.has(pm.category) ? 150 + (l - 120) * 0.8 : -1; asset.data.set(v >= 0 ? [v, v, v, 255] : [grey.data[p * 4], grey.data[p * 4 + 1], grey.data[p * 4 + 2], 255], p * 4); }
    aiDrift(asset, pm.id);
    const ob = opaqueBox(asset), clean = ob ? cleanPiece(asset, { x0: ob.x0 / AW, y0: ob.y0 / AH, x1: ob.x1 / AW, y1: ob.y1 / AH }) : null;
    if (clean) asset.data.set(clean.data);
    const within = new Uint8Array(W * H);
    {
      const alone = buildScene({ ...onWall, pieces: onWall.pieces.filter((p) => p.id === pm.id) }, false).scene;
      hideOthers(alone); keepInFrame(alone, camera, wallLength(m, wall) / 2);
      const ta = trace(alone, camera, W, H), ka = ta.ids.indexOf(pm.id);
      for (let p = 0; p < W * H; p++) if (ka >= 0 && ta.id[p] === ka) within[p] = 1;
    }
    const target = exactBox(box, W, H);
    const colourTo = RECOLOURED.has(pm.category) ? pm.color : null;
    const order = { ids, id: pm.id, isStanding, own: within };
    // the steps one at a time, for the pictures
    const placed = step4Scale(asset, target, W, H, false, within);
    // no shadow yet: the shadow image is only the piece's own cut (black where it is), as a PRO layer needs
    const cut = white(W, H);
    for (let p = 0; p < W * H; p++) if (placed.alpha[p] >= 0.5) cut.data.set([0, 0, 0], p * 4);
    const material: Layer = { colour: step2Material(placed.colour, placed.alpha, colourTo), alpha: placed.alpha, shadow: cut };
    const assembled = step4Order(material, order);
    const shadowed = step4Order({ ...material, shadow: castShadow(placed.alpha, W, H, "standing") }, order);
    // and the whole piece through the pipeline, as runner.ts runs it
    const final = pieceLayer({ src: asset, target, W, H, outline: within, colourTo, light: { normals: tPhoto.normal, light: roomCam, studio: LIB_LIGHT, tint, level }, order, edges: true });
    done.push({ z: zOf(pm.id), material, assembled, shadowed, final });
    // step 3: what the layer saves
    facts.push({ name: pm.name, ...layerFacts(pm, comp.items.find((it) => it.key === pm.id), box, !!colourTo) });
  }
  done.sort((a, b) => a.z - b.z);
  const draw = (pick: (d: Done) => Layer) => done.reduce((img, d) => drawPro(img, pick(d)), plate);
  // step 2 on its own: each piece's material, on white
  writeFileSync(`${OUT}/${tag}-2-materials.png`, encodePng(done.reduce((img, d) => paste(img, d.material), white(W, H))));
  writeFileSync(`${OUT}/${tag}-4-assembled.png`, encodePng(draw((d) => d.assembled)));
  writeFileSync(`${OUT}/${tag}-5-shadows.png`, encodePng(draw((d) => d.shadowed)));
  writeFileSync(`${OUT}/${tag}-6-light.png`, encodePng(draw((d) => d.final)));
  writeFileSync(`${OUT}/${tag}-facts.json`, JSON.stringify({ width: W, height: H, light: state.roomLight ?? { preset: "window" }, aiFinishIsTold: lightWordsFor(m, wall), layers: facts }, null, 1));
}

it("the layer algorithm, step by step, on the reference room", () => {
  mkdirSync(OUT, { recursive: true });
  const ref = CASES.find((c) => c.name === "reference")!.state;
  run(ref, "window");
  run({ ...ref, roomLight: { preset: "evening" } } as JourneyState, "evening");
});
