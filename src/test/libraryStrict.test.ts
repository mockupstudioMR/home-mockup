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

describe("composeWall: standing pieces drawn by their real distance from the wall", () => {
  it("a floor lamp behind the sofa goes under it, an armchair in front of it over it, whatever their types", async () => {
    const { composeWall } = await import("@/journey/wallScenes/composition");
    const piece = (id: string, category: string, name: string, cz: number) => ({ id, category, name, cx: 2, cz, w: 1, d: 0.8, rot: 0 });
    const m = { room: { w: 5, l: 5, h: 2.6 }, pieces: [piece("lamp", "lamp", "Floor lamp", 0.25), piece("sofa", "sofa", "3-seat sofa", 0.5), piece("arm", "chair", "Armchair", 1.4), piece("rug", "rug", "Rug", 1.2)], extras: [] } as never;
    const canvas = { width: 1000, height: 600, pxPerCm: 2, wallX: 0, wallY: 0, lengthCm: 500, heightCm: 300, preset: "x" } as never;
    // the boxes' bottoms would order them otherwise (the lamp's foot lowest in the picture)
    const c = composeWall(m, "A", { lamp: [10, 20, 8, 75], sofa: [12, 50, 40, 30], arm: [40, 55, 15, 25], rug: [5, 70, 80, 25] }, canvas, []);
    const z = Object.fromEntries(c.items.map((it) => [it.key, it.zOrder]));
    expect(z.rug).toBeLessThan(z.lamp);
    expect(z.lamp).toBeLessThan(z.sofa);
    expect(z.sofa).toBeLessThan(z.arm);
  });
});

describe("align: the AI's empty room stands on the 3D room's floor line", () => {
  it("finds the wall's foot below the skirting and moves it to where the 3D view has it", async () => {
    const { floorLineOf, moveFloorLine } = await import("@/journey/wallScenes/align");
    const w = 120, h = 100, img: Rgba = { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
    const n = (x: number, y: number) => { const v = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return v - Math.floor(v) - 0.5; };
    // the AI drew the wall's foot at row 66 (skirting rows 62–65); the 3D view has it at 60
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) img.data.set([...(y < 62 ? [220, 214, 200] : y < 66 ? [245, 244, 240] : [150 + n(x, y) * 30, 110 + n(x, y) * 24, 80 + n(x, y) * 20]), 255], (y * w + x) * 4);
    expect(floorLineOf(img, 60)).toBe(66);
    const moved = moveFloorLine(img, 66, 60);
    expect(floorLineOf(moved, 60)).toBeGreaterThanOrEqual(59);
    expect(floorLineOf(moved, 60)).toBeLessThanOrEqual(61);
    expect(Array.from(moved.data.slice(0, 4))).toEqual(Array.from(img.data.slice(0, 4))); // the top stays
  });
  it("finds nothing on a picture with no straight line across", async () => {
    const { floorLineOf } = await import("@/journey/wallScenes/align");
    const w = 60, h = 60, img: Rgba = { data: new Uint8ClampedArray(w * h * 4).fill(200), width: w, height: h };
    expect(floorLineOf(img, 30)).toBeNull();
  });
});

describe("libraryChoices: a piece faces the way the wall sees it", () => {
  it("a piece turned sideways uses its side, or the other side mirrored; with no side at all it is listed", async () => {
    const { libraryChoices } = await import("@/journey/library/choose");
    const a = (category: string, shape: string, view: number) => [`${category}:${shape}:${view}`, { key: { category, shape, view }, pieceUrl: "p", referenceUrl: "r", width: 1024, height: 1024, approved: true }] as const;
    const lib = new Map([a("chair", "tub", 0), a("chair", "tub", 270), a("sofa", "straight", 0)]) as never;
    // rot -90° on wall A is seen from its left side (view 90)
    const items = [{ id: "c", title: "Armchair", group: "furniture", current: "", mainName: "", alts: [] }, { id: "s", title: "Sofa", group: "furniture", current: "", mainName: "", alts: [] }] as WallItem[];
    const m = { pieces: [{ id: "c", category: "chair", shape: "tub", rot: Math.PI / 2, color: "#888888" }, { id: "s", category: "sofa", shape: "straight", rot: Math.PI / 2, color: "#888888" }], extras: [], palette: [] } as never;
    const r = libraryChoices(items, m, "A", lib);
    const c = r.choice.get("c")![0];
    expect([90, 270]).toContain(c.key.view);
    expect(c.flip).toBe(c.key.view === 270 ? true : undefined);
    expect(r.choice.get("s")![0].key.view).toBe(0);
    expect(r.facingWrong).toEqual(["Sofa"]);
  });
});

describe("openingOption: door and window options without the image AI", () => {
  it("recolours the whole door, but only a window's frames (never the glass or the view)", async () => {
    const { openingOption } = await import("@/journey/wallScenes/openingOptions");
    const w = 20, h = 10, img: Rgba = { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
    for (let p = 0; p < w * h; p++) img.data.set(p % w < 4 ? [240, 238, 235, 255] : [120, 170, 220, 255], p * 4); // frame | sky
    const mask = new Float32Array(w * h).fill(1);
    const win = openingOption(img, mask, "window-1", { name: "Black metal frames", target: "slim black metal frames" }, "#A07850")!;
    expect(win.data[0]).toBeLessThan(60); // the frame is black now
    expect(Array.from(win.data.slice(10 * 4, 10 * 4 + 3))).toEqual([120, 170, 220]); // the view stays
    const door = openingOption(img, mask, "doors", { name: "Sage", target: "the same door painted sage (#9BAA8F), satin finish" }, "#A07850")!;
    expect(door.data[10 * 4 + 1]).toBeGreaterThan(door.data[10 * 4 + 2]); // the whole door, sage (green over blue)
    expect(openingOption(img, mask, "doors", { name: "Something", target: "no colour" }, "#A07850")).toBeNull();
  });
});

describe("no image AI unless asked: the whole-room picture is never made with the walls", () => {
  it("wallsToMake lists the walls only", async () => {
    const { wallsToMake } = await import("@/journey/wallScenes/runner");
    const { EMPTY } = await import("@/journey/state");
    expect(wallsToMake(EMPTY as never)).not.toContain("room");
  });
});

describe("floorFromPattern: a floor option never glows", () => {
  it("on a floor drawn much brighter than its colour (the 3D room, from above), a light oak option stays light oak", async () => {
    const { floorFromPattern } = await import("@/journey/wallScenes/floorOptions");
    const w = 40, h = 20, plate: Rgba = { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
    for (let p = 0; p < w * h; p++) plate.data.set([250, 245, 230, 255], p * 4); // the 3D room's floor: nearly white
    const floor = new Float32Array(w * h).fill(1);
    const pattern: Rgba = { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
    for (let p = 0; p < w * h; p++) pattern.data.set([200, 170, 130, 255], p * 4);
    const out = floorFromPattern(plate, floor, pattern, "#7A5A40", "#CDB089"); // the room's floor colour: dark oak
    const [r, g, b] = Array.from(out.data.slice(0, 3));
    expect(r).toBeLessThan(250); expect(r).toBeGreaterThan(g); expect(g).toBeGreaterThan(b); // light oak, not blown out
  });
});
