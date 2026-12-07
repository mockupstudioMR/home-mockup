import { describe, expect, it } from "vitest";
import { strayThings } from "@/journey/wallScenes/strays";
import { floorFromPattern, floorOptionFor } from "@/journey/wallScenes/floorOptions";
import { libraryChoices } from "@/journey/library/choose";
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
