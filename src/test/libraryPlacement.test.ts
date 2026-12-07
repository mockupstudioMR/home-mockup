import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { exactBox, keepOffOthers, placePiece } from "@/journey/library/compose";
import { outlineBox, screenBox } from "@/journey/showroom3d/scene";
import { pxBox, type Rgba } from "@/journey/wallScenes/layers";

const W = 60, H = 40;
const blank = (w = W, h = H): Rgba => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });

describe("a library piece placed exactly on its 3D outline", () => {
  it("its box in pixels is the box itself, never grown (pxBox always adds 6 px for cutting room)", () => {
    expect(exactBox([10, 25, 50, 50], W, H)).toEqual({ x0: 6, y0: 10, x1: 36, y1: 30 });
    expect(pxBox([10, 25, 50, 50], W, H, 0)).toEqual({ x0: 0, y0: 4, x1: 42, y1: 36 });
  });
  it("a rounded piece's outline box is tighter than its 3D box's corners", () => {
    const cam = new THREE.OrthographicCamera(-2, 2, 2, -2, 0.1, 20);
    cam.position.set(0, 2, 6); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
    const ball = new THREE.Group();
    ball.add(new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16)));
    const tight = outlineBox(ball, cam)!, loose = screenBox(ball, cam)!;
    expect(tight[2]).toBeLessThan(loose[2] + 0.01);
    expect(tight[3]).toBeLessThan(loose[3] - 3); // seen from above, the box's corners reach well past the ball
  });
});

describe("a placed library piece kept off the pieces in front of it", () => {
  // a chair (id 2) at x 20–40, y 10–35, tucked under a desk (id 1) whose top hides its seat at y 18–22
  const ids = { data: new Uint16Array(W * H), keys: ["desk", "chair", "floor"] };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) ids.data[y * W + x] = y >= 30 ? 3 : y >= 18 && y < 22 && x >= 10 && x < 50 ? 1 : x >= 20 && x < 40 && y >= 10 && y < 35 ? 2 : 0;
  const src = blank(10, 10);
  for (let i = 0; i < 100; i++) src.data.set([90, 140, 100, 255], i * 4);
  const placed = placePiece(src, { x0: 20, y0: 10, x1: 40, y1: 35 }, W, H);
  const shadow = blank(); shadow.data.fill(255);
  for (let p = 0; p < W * H; p++) if (placed.alpha[p]) shadow.data.fill(0, p * 4, p * 4 + 3);
  for (let p = 35 * W; p < 37 * W; p++) shadow.data.fill(120, p * 4, p * 4 + 3); // its contact shadow on the floor
  const kept = keepOffOthers({ ...placed, shadow }, ids, "chair", (id) => id === "desk" || id === "chair");

  it("loses the pixels where the desk stands in front of it, keeps the rest whole", () => {
    expect(kept.alpha[20 * W + 30]).toBe(0);
    expect(Array.from(kept.colour.data.slice((20 * W + 30) * 4, (20 * W + 30) * 4 + 3))).toEqual([0, 0, 0]);
    expect(kept.shadow.data[(20 * W + 30) * 4]).toBe(255); // so the desk shows there, never blackened
    expect(kept.alpha[12 * W + 30]).toBe(1); // its back above the desk
    expect(kept.alpha[32 * W + 30]).toBe(1); // below it, where the id render shows the floor: still the chair
  });
  it("keeps its shadow on the floor", () => {
    expect(kept.shadow.data[(36 * W + 30) * 4]).toBe(120);
  });
  it("loses pixels only inside its own whole outline: outside it, the piece shown is behind it", () => {
    // its own 3D outline is x 20–40 but only y 10–20 (say the main style is short): a taller alternative placed by
    // the same box overlaps the desk at y 20–22, which there stands behind it, so it keeps those pixels
    const within = new Uint8Array(W * H).map((_, p) => { const x = p % W, y = Math.floor(p / W); return x >= 20 && x < 40 && y >= 10 && y < 20 ? 1 : 0; });
    const inside = keepOffOthers({ ...placed, shadow }, { data: Uint16Array.from(ids.data, (v, p) => (Math.floor(p / W) === 19 && v === 2 ? 1 : v)), keys: ids.keys }, "chair", (id) => id === "desk" || id === "chair", within);
    expect(inside.alpha[19 * W + 30]).toBe(0); // inside its outline, the desk in front: kept off it
    expect(inside.alpha[21 * W + 30]).toBe(1); // outside its outline: the desk is behind, the order decides
    // and its shadow image black there: the chair covers the desk behind it (a white shadow image left the chair
    // see-through, lighten mixing in the desk under it)
    expect(inside.shadow.data[(21 * W + 30) * 4]).toBe(0);
  });
  it("changes nothing where no other piece stands", () => {
    const none = keepOffOthers({ ...placed, shadow }, { data: new Uint16Array(W * H), keys: [] }, "chair", () => true);
    expect(Array.from(none.alpha)).toEqual(Array.from(placed.alpha));
  });
});
