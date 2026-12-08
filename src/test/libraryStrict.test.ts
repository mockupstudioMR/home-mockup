import { describe, expect, it } from "vitest";
import { strayThings } from "@/journey/wallScenes/strays";
import { floorFromPattern, floorOptionFor } from "@/journey/wallScenes/floorOptions";
import { libraryChoices } from "@/journey/library/choose";
import { castShadow, keepOffOthers } from "@/journey/library/compose";
import type { Rgba } from "@/journey/wallScenes/layers";
import type { WallItem } from "@/journey/wallScenes/items";

const W = 320, H = 200, FLOOR = 130;
const noise = (x: number, y: number) => { const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return n - Math.floor(n) - 0.5; };
/** An empty room: warm white wall with a soft light falloff, oak floor with plank grain, a window. */
function room(): Rgba {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, fall = 1 - (0.12 * x) / W;
    if (y < FLOOR) d.set([236 * fall + noise(x, y) * 6, 230 * fall + noise(x, y) * 6, 220 * fall + noise(x, y) * 6, 255], i);
    else { const plank = (Math.floor(y / 6) % 3) * 8; d.set([168 - plank + noise(x, y) * 20, 128 - plank + noise(x, y) * 16, 90 - plank + noise(x, y) * 12, 255], i); }
  }
  return { data: d, width: W, height: H };
}
// the 3D room's ids: walls 1, floor 2, a window 3 at x 200–260, y 30–100
const ids = { data: new Uint16Array(W * H), keys: ["walls", "floor", "window-1"], width: W, height: H };
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) ids.data[y * W + x] = y < FLOOR ? (x >= 200 && x < 260 && y >= 30 && y < 100 ? 3 : 1) : 2;
const paint = (img: Rgba, x0: number, y0: number, x1: number, y1: number, rgb: number[]) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) img.data.set([...rgb, 255], (y * W + x) * 4); };

describe("strayThings: the empty room is only the bare room", () => {
  it("finds nothing in a bare room with light falloff, plank grain and a window", () => {
    const img = room();
    paint(img, 200, 30, 260, 100, [170, 200, 225]); // the window's view
    expect(strayThings(img, ids, FLOOR)).toEqual([]);
  });
  it("finds a painting the AI hung on the wall", () => {
    const img = room();
    paint(img, 60, 30, 130, 80, [120, 90, 70]);
    const f = strayThings(img, ids, FLOOR);
    expect(f.length).toBeGreaterThan(0);
    expect(f[0].on).toBe("wall");
    expect(f[0].x0).toBeLessThanOrEqual(64);
    expect(f[0].x1).toBeGreaterThanOrEqual(126);
  });
  it("finds a cabinet standing on the floor", () => {
    const img = room();
    paint(img, 100, 140, 180, 185, [60, 60, 66]);
    expect(strayThings(img, ids, FLOOR).some((f) => f.on === "floor")).toBe(true);
  });
});

describe("floorFromPattern: a floor option without the image AI", () => {
  it("replaces only the floor, keeps the photo's light on it, and gives the option's colour", () => {
    const plate = room();
    // the photo's floor is darker on the right (light falloff): the new floor must be too
    for (let y = FLOOR; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) plate.data[(y * W + x) * 4 + c] *= 1 - (0.3 * x) / W;
    const floor = new Float32Array(W * H);
    for (let p = FLOOR * W; p < W * H; p++) floor[p] = 1;
    // the 3D room's render of the new floor: plain light oak, a row short of the photo's floor line
    const pattern: Rgba = { data: new Uint8ClampedArray(W * H * 4), width: W, height: H };
    for (let y = FLOOR + 1; y < H; y++) for (let x = 0; x < W; x++) pattern.data.set([250, 215, 167, 255], (y * W + x) * 4);
    const out = floorFromPattern(plate, floor, pattern, "#A0784F", "#CDB089");
    // the wall is untouched
    expect(Array.from(out.data.slice(0, 40))).toEqual(Array.from(plate.data.slice(0, 40)));
    const at = (x: number, y: number) => Array.from(out.data.slice((y * W + x) * 4, (y * W + x) * 4 + 3));
    // the photo's light: the left brighter than the right
    expect(at(20, 170)[0]).toBeGreaterThan(at(300, 170)[0] + 20);
    // the option's colour (light oak, warm), not the old floor's grain or tone
    const [r, g, b] = at(160, 170);
    expect(r).toBeGreaterThan(g); expect(g).toBeGreaterThan(b);
    expect(r).toBeGreaterThan(150);
    // the floor row the render missed takes the floor under it
    expect(at(160, FLOOR)).toEqual(at(160, FLOOR + 1));
  });
  it("knows the floor options items.ts offers", () => {
    expect(floorOptionFor("Herringbone parquet", "#A0784F")).toEqual({ pattern: "herringbone", hex: "#A0784F" });
    expect(floorOptionFor("Light oak planks", "#A0784F")?.pattern).toBe("planks");
    expect(floorOptionFor("Marble", "#A0784F")).toBeNull();
  });
});

describe("library walls: only library pieces", () => {
  it("leaves out the AI painting or shelves offered for a bare wall", () => {
    const items = [{ id: "decor-A", title: "Wall decor", group: "decor", current: "", mainName: "Bare wall", alts: [{ name: "Large painting", target: "" }] }] as WallItem[];
    const r = libraryChoices(items, { pieces: [], extras: [], palette: [] } as never, "A", new Map());
    expect(items).toEqual([]);
    expect(r.leftOut).toEqual(["Wall decor"]);
  });
});

describe("keepOffOthers: a piece is never see-through", () => {
  it("keeps its shadow image black wherever it keeps its own pixels, white only where it gave them up", () => {
    const w = 20, h = 10, alpha = new Float32Array(w * h);
    for (let y = 2; y < 8; y++) for (let x = 2; x < 18; x++) alpha[y * w + x] = 1;
    const colour: Rgba = { data: new Uint8ClampedArray(w * h * 4).fill(200), width: w, height: h };
    // the 3D room: another piece (2) shows over x 10–20; the sofa's own 3D outline only reaches x 14
    const ids = { data: Uint16Array.from({ length: w * h }, (_, p) => (p % w >= 10 ? 2 : 1)), keys: ["sofa", "table"] };
    const within = Uint8Array.from({ length: w * h }, (_, p) => (p % w < 14 ? 1 : 0));
    const out = keepOffOthers({ alpha, colour, shadow: castShadow(alpha, w, h) }, ids, "sofa", () => true, within);
    const at = (x: number, y: number) => out.shadow.data[(y * w + x) * 4];
    expect(out.alpha[5 * w + 12]).toBe(0); // inside its outline, behind the table: given up
    expect(at(12, 5)).toBe(255);
    expect(out.alpha[5 * w + 16]).toBe(1); // outside its 3D outline: kept (a real piece wider than its sketch)
    expect(at(16, 5)).toBe(0); // and blacked out under it, so nothing shows through
  });
});

describe("surfacesFromGuide: when outlining the empty room fails, its surfaces come from the 3D view", () => {
  it("floor below the wall's foot, door from the id render, wall the rest above", async () => {
    const { surfacesFromGuide } = await import("@/journey/wallScenes/runner");
    const w = 40, h = 20, ids = new Uint16Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) ids[y * w + x] = y >= 14 ? 2 : x >= 30 && x < 36 && y >= 4 ? 3 : 1;
    const g = { width: w, height: h, boxes: { floor: [0, 70, 100, 30] as [number, number, number, number] }, ids: { data: ids, keys: ["walls", "floor", "doors"] } };
    const m = surfacesFromGuide(g, ["walls", "floor", "doors", "window-x"], w, h);
    expect(m.floor[15 * w + 5]).toBe(1); expect(m.floor[13 * w + 5]).toBe(0);
    expect(m.doors[8 * w + 32]).toBe(1); expect(m.walls[8 * w + 32]).toBe(0);
    expect(m.walls[8 * w + 5]).toBe(1);
    expect(m["window-x"]).toBeUndefined();
  });
});

describe("wallInLight: a new wall colour reaches the whole wall, sunlit or shaded", () => {
  it("adds the bright and the shaded wall the fill stopped at, not the door, skirting or a red cabinet", async () => {
    const { wallInLight } = await import("@/journey/wallScenes/runner");
    const w = 40, h = 20, img: Rgba = { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
    const set = (x: number, y: number, c: number[]) => img.data.set([...c, 255], (y * w + x) * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) set(x, y, y < 16 ? [200, 190, 170] : [150, 110, 80]);
    for (let y = 0; y < 6; y++) for (let x = 0; x < 20; x++) set(x, y, [250, 238, 213]); // sun: the same colour, brighter
    for (let y = 8; y < 14; y++) for (let x = 2; x < 8; x++) set(x, y, [180, 40, 40]); // a red cabinet in the room
    const fill = new Float32Array(w * h), guide = new Float32Array(w * h);
    for (let y = 0; y < 16; y++) for (let x = 0; x < w; x++) { guide[y * w + x] = x >= 30 && x < 36 ? 0 : 1; if (y >= 6 && y < 14 && x >= 10 && x < 30) fill[y * w + x] = 1; }
    const out = wallInLight(img, fill, guide, 14);
    expect(out[2 * w + 5]).toBe(1); // the sunlit wall
    expect(out[10 * w + 4]).toBe(0); // the red cabinet
    expect(out[5 * w + 32]).toBe(0); // the door (not wall in the 3D view)
    expect(out[15 * w + 20]).toBe(0); // the skirting band
  });
});
