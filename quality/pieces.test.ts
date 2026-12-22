/**
 * The piece check (src/journey/library/pieceCheck.ts) on the 3D room's own pieces: each, with the AI's usual drift,
 * passes; the same piece turned to its side doesn't (round pieces look the same from every side).
 */
import { expect, it } from "vitest";
import type * as THREE from "three";
import { LIB_CAMERA, LIB_CATEGORIES, type LibKey } from "@/journey/library/pieceLibrary";
import { LIBRARY } from "@/journey/showroom3d/library";
import { sampleRoom } from "@/journey/library/reference";
import { buildScene, elevationCamera, screenBox } from "@/journey/showroom3d/scene";
import { checkPiece } from "@/journey/library/pieceCheck";
import type { Rgba } from "@/journey/wallScenes/layers";
import { aiDrift, trace } from "./layerBench";

/** The piece alone at the library camera, framed square round it like its library picture (reference.ts). */
function sample(k: LibKey) {
  const { m, id } = sampleRoom(k), cam = elevationCamera(m.room, "A", 1.5, LIB_CAMERA.floorM, (LIB_CAMERA.pitchDeg * Math.PI) / 180) as THREE.OrthographicCamera;
  const sc = buildScene(m, false).scene;
  sc.traverse((o) => { if (o.userData.id === "walls" && o.userData.wall && o.userData.wall !== "A") o.visible = false; });
  const b = screenBox(sc.children.find((c) => c.userData.id === id)!, cam)!, fw = cam.right - cam.left, fh = cam.top - cam.bottom;
  const half = Math.max((b[2] / 100) * fw, (b[3] / 100) * fh) * 0.65, cx = cam.left + ((b[0] + b[2] / 2) / 100) * fw, cy = cam.top - ((b[1] + b[3] / 2) / 100) * fh;
  Object.assign(cam, { left: cx - half, right: cx + half, top: cy + half, bottom: cy - half });
  cam.updateProjectionMatrix();
  const S = 256, t = trace(sc, cam, S, S), n = t.ids.indexOf(id), mask = new Uint8Array(S * S);
  const img: Rgba = { data: new Uint8ClampedArray(S * S * 4), width: S, height: S };
  for (let p = 0; p < S * S; p++) if (n >= 0 && t.id[p] === n) { mask[p] = 1; img.data.set([200, 198, 192, 255], p * 4); }
  return { img, sketch: { mask, width: S, height: S } };
}

it.each(LIB_CATEGORIES)("%s: a good piece passes, and turned sideways fails", async (c) => {
  // the first three of each (all 65 passed on 22 Dec 2026, at 256 and 320 px): the full set takes 7 minutes
  for (const [i, sh] of LIBRARY[c].slice(0, 3).entries()) {
    // the test runner needs a breath between two ray-traced pieces
    await new Promise((ok) => setTimeout(ok, 0));
    const k = { category: c, shape: sh.id, view: 0 } as LibKey, s = sample(k);
    aiDrift(s.img, sh.id);
    expect(checkPiece(s.img, s.sketch, c).faults, sh.id).toEqual([]);
    // round pieces, plants and lamps have no side to tell apart
    if (i || ["side", "plant", "lamp"].includes(c)) continue;
    expect(checkPiece(sample({ ...k, view: 90 }).img, s.sketch, c).ok, `${sh.id} seen from its side`).toBe(false);
  }
});
