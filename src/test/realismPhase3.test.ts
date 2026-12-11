import { describe, expect, it } from "vitest";
import { MATERIAL_KINDS, fabricOnly, floorReflection, shadeBySurface, type SurfacePass } from "@/journey/library/materials";
import { recolour } from "@/journey/library/compose";
import { lightInWords, sceneConfig } from "@/journey/wallScenes/sceneConfig";
import type { Rgba } from "@/journey/wallScenes/layers";

const W = 20, H = 10;
const pic = (f: (x: number, y: number) => number[]): Rgba => { const d = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) d.set([...f(x, y), 255], (y * W + x) * 4); return { data: d, width: W, height: H }; };
const all = new Float32Array(W * H).fill(1);
const code = (k: string) => MATERIAL_KINDS.indexOf(k as never);
/** A pass where the left half faces left, the right half faces right; one material everywhere. */
const pass = (kind: string, normalOf: (x: number, y: number) => number[] = (x) => (x < 10 ? [-0.8, 0, 0.6] : [0.8, 0, 0.6])): SurfacePass => {
  const normal = new Float32Array(W * H * 3), material = new Uint8Array(W * H).fill(code(kind));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) normal.set(normalOf(x, y), (y * W + x) * 3);
  return { normal, material, width: W, height: H };
};
const at = (img: Rgba, x: number, y: number, c = 0) => img.data[(y * W + x) * 4 + c];

describe("light by surface and material", () => {
  const grey = pic(() => [150, 150, 150]);
  it("sun from the right: the faces turned to it lighter, the others darker, within a modest range (no double light)", () => {
    const out = shadeBySurface(grey, all, pass("paint"), () => true, [0.9, 0.2, 0.4]);
    expect(at(out, 17, 5)).toBeGreaterThan(at(out, 2, 5) + 25);
    expect(at(out, 17, 5)).toBeLessThanOrEqual(Math.ceil(150 * 1.3));
    expect(at(out, 2, 5)).toBeGreaterThanOrEqual(Math.floor(150 * 0.75));
  });
  it("in the library's own light nothing changes (its picture already has that light)", () => {
    const out = shadeBySurface(grey, all, pass("paint"), () => true, [-0.55, 0.65, 0.55]);
    expect(Math.abs(at(out, 2, 5) - 150)).toBeLessThanOrEqual(1);
    expect(Math.abs(at(out, 17, 5) - 150)).toBeLessThanOrEqual(1);
  });
  it("velvet sheens towards its grazing edges; metal and leather catch a highlight where they face light and camera", () => {
    const edgeOn = pass("velvet", (x) => (x < 10 ? [0, 0, 1] : [0.95, 0, 0.3]));
    const v = shadeBySurface(grey, all, edgeOn, () => true, [-0.55, 0.65, 0.55]);
    expect(at(v, 17, 5)).toBeGreaterThan(at(v, 2, 5) + 15);
    const facing = pass("metal", () => [0, 0.45, 0.89]);
    const mt = shadeBySurface(grey, all, facing, () => true, [0, 0.8, 0.6]);
    expect(at(mt, 5, 5)).toBeGreaterThan(200);
    const lt = shadeBySurface(grey, all, pass("leather", () => [0, 0.45, 0.89]), () => true, [0, 0.8, 0.6]);
    expect(at(lt, 5, 5)).toBeGreaterThan(at(grey, 5, 5) + 15);
    expect(at(lt, 5, 5)).toBeLessThan(at(mt, 5, 5));
  });
  it("only on this piece's own pixels of the pass (another piece in front: untouched)", () => {
    const out = shadeBySurface(grey, all, pass("paint"), (p) => p % W < 10, [0.9, 0.2, 0.4]);
    expect(at(out, 17, 5)).toBe(150);
  });
});

describe("materials from the 3D room", () => {
  it("the recolour never dyes a part the 3D room says is metal or wood, even when it is grey", () => {
    const greyPiece = pic(() => [160, 160, 160]);
    const p = pass("fabric");
    for (let y = 0; y < H; y++) for (let x = 10; x < W; x++) p.material[y * W + x] = code("metal");
    const out = recolour(greyPiece, all, "#8B1A1A", fabricOnly(p, () => true));
    expect(at(out, 3, 5)).toBeGreaterThan(at(out, 3, 5, 2) + 30); // fabric: dyed red
    expect(at(out, 15, 5)).toBe(160); // metal: its own grey
    expect(at(recolour(greyPiece, all, "#8B1A1A"), 15, 5)).not.toBe(160); // (the guess alone would dye it)
  });
  it("a polished floor shows a faint mirrored piece under it, only on bare floor and fading out", () => {
    const alpha = new Float32Array(W * H).map((_, p) => (Math.floor(p / W) < 5 && p % W >= 5 && p % W < 15 ? 1 : 0));
    const colour = pic((x, y) => (y < 5 && x >= 5 && x < 15 ? [200, 100, 50] : [0, 0, 0]));
    const out = floorReflection(colour, alpha, (p) => p % W !== 12, 0.2, 0.6);
    expect(at(out, 8, 5)).toBeGreaterThan(at(out, 8, 7)); // strongest at the foot
    expect(at(out, 8, 5)).toBeGreaterThan(0);
    expect(at(out, 12, 5)).toBe(0); // not floor there (a rug): nothing
    expect(at(out, 2, 6)).toBe(0); // not under the piece
    expect(at(out, 8, 2)).toBe(200); // the piece itself unchanged
  });
});

describe("fabric recolour in linear light", () => {
  const sat = (img: Rgba, x: number, y: number) => { const i = (y * W + x) * 4, d = img.data, mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]); return mx ? (mx - mn) / mx : 0; };
  // grey cover lit from the left, a dark seam down column 10
  const cover = pic((x) => { const v = x === 10 ? 45 : 140 + (10 - x) * 5; return [v, v, v]; });
  it("a deep seam is the same fabric in shadow: dyed, not left a dead grey line", () => {
    const out = recolour(cover, all, "#4E1757", undefined, "velvet");
    expect(sat(out, 10, 5)).toBeGreaterThan(0.4);
    expect(at(out, 10, 5, 2)).toBeGreaterThan(at(out, 10, 5, 1));
  });
  it("the lit side is not more saturated than the chosen colour (no neon highlights), the shade side richer", () => {
    const out = recolour(cover, all, "#A8461C", undefined, "velvet");
    const tint = (0xa8 - 0x1c) / 0xa8;
    expect(sat(out, 1, 5)).toBeLessThanOrEqual(tint + 0.02);
    expect(at(out, 1, 5)).toBeGreaterThan(at(out, 18, 5) + 30); // its light kept
  });
  it("a painted door keeps its dark metal knob", () => {
    const door = pic((x) => (x === 5 ? [40, 40, 40] : [200, 200, 200]));
    expect(at(recolour(door, all, "#2F4F6F", undefined, "paint"), 5, 5)).toBe(40);
  });
});

describe("scene configuration", () => {
  const m = { room: { w: 5, l: 5, h: 2.6 }, openings: [{ id: "w1", wall: "D", kind: "window", at: 4, width: 1.4, sill: 0.9, head: 2.3, arched: false }], pieces: [{ id: "s", name: "Sofa", category: "sofa", cx: 2.5, cz: 0.5, w: 2.3, d: 0.95, h: 0.8, rot: 0 }] } as never;
  it("records the room, camera and light every layer of a wall was made with", () => {
    const c = sceneConfig({ m, wall: "A", width: 1792, height: 1008, floorM: 1.6, pitch: 0.28, light: { dir: [-0.8, 0.37, 0.47], from: "sun", exposure: 0.86, sun: true, sunElevationDeg: 22 }, softEdges: true });
    expect(c.space.room).toEqual({ widthM: 5, lengthM: 5, heightM: 2.6 });
    expect(c.space.pieces[0]).toMatchObject({ id: "s", centre: [2.5, 0.5], size: [2.3, 0.95, 0.8] });
    expect(c.camera).toMatchObject({ wall: "A", projection: "orthographic", width: 1792, height: 1008 });
    expect(c.light.sun).toEqual({ elevationDeg: 22, through: "window w1 on wall D" });
    expect(c.render.edges).toBe("soft");
    expect(JSON.parse(JSON.stringify(c))).toEqual(c); // plain data, stored in the manifest
  });
  it("the photoreal prompt keeps the wall's own light", () => {
    const c = sceneConfig({ m, wall: "A", width: 10, height: 10, floorM: 1, pitch: 0.2, light: { dir: [-0.8, 0.37, 0.47], from: "sun", exposure: 0.86, sun: true, sunElevationDeg: 22 }, softEdges: true });
    expect(lightInWords(c)).toContain("sun coming in from the left through the window");
    expect(lightInWords(undefined)).toBe("one soft daylight from the upper left");
  });
});
