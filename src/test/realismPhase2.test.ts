import { describe, expect, it } from "vitest";
import { featherEdge } from "@/journey/library/compose";
import { drawPro } from "@/journey/wallScenes/proLayers";
import { SUN_EXPOSURE, exposed, inSun } from "@/journey/wallScenes/roomFrom3D";
import type { Rgba } from "@/journey/wallScenes/layers";

const W = 20, H = 12;
const pic = (f: (x: number, y: number) => number[]): Rgba => { const d = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) d.set([...f(x, y), 255], (y * W + x) * 4); return { data: d, width: W, height: H }; };
const at = (img: Rgba, x: number, y: number) => img.data[(y * W + x) * 4];

// a piece: a block x 5..14, y 3..8, colour 200 on black; its shadow image black on it, white round it
const inBlock = (x: number, y: number) => x >= 5 && x < 15 && y >= 3 && y < 9;
const alpha = new Float32Array(W * H).map((_, p) => (inBlock(p % W, Math.floor(p / W)) ? 1 : 0));
const piece = { alpha, colour: pic((x, y) => (inBlock(x, y) ? [200, 200, 200] : [0, 0, 0])), shadow: pic((x, y) => (inBlock(x, y) ? [0, 0, 0] : [255, 255, 255])) };
const room = pic(() => [60, 60, 60]);

describe("soft edges (pro-soft)", () => {
  it("an edge pixel against the room is partly the piece, partly the room: between the two, not a hard step", () => {
    const soft = featherEdge(piece);
    const out = drawPro(room, { ...soft, soft: true });
    expect(at(out, 10, 5)).toBe(200); // inside: the piece
    expect(at(out, 1, 1)).toBe(60); // away from it: the room
    const inner = at(out, 5, 5), outer = at(out, 4, 5);
    expect(inner).toBeGreaterThan(60); expect(inner).toBeLessThan(200);
    expect(outer).toBeGreaterThan(60); expect(outer).toBeLessThan(inner);
    // exact mix: the inner edge pixel covers 0.5 + 0.5·5/8 of itself
    const a = 0.5 + (0.5 * 5) / 8;
    expect(inner).toBeCloseTo(200 * a + 60 * (1 - a), -0.6);
    expect(Array.from(soft.alpha)).toEqual(Array.from(alpha)); // what the piece is doesn't change
  });
  it("never soft against another piece: no seam of room between two pieces", () => {
    const other = (p: number) => p % W === 4; // the column left of the block is another piece
    const soft = featherEdge(piece, other);
    expect(at(soft.colour, 5, 5)).toBe(200);
    expect(at(soft.shadow, 5, 5)).toBe(0);
    expect(at(soft.colour, 4, 5)).toBe(0);
    expect(at(soft.colour, 14, 5)).toBeLessThan(200); // the other side, against the room, is soft
  });
  it("hard pieces are drawn as before (lighten)", () => {
    const out = drawPro(room, piece);
    expect(at(out, 5, 5)).toBe(200); expect(at(out, 4, 5)).toBe(60);
  });
});

describe("sun through the openings", () => {
  it("the sun brightens the wall and floor where it falls, warmer; nothing elsewhere; the exposure takes the room down first", () => {
    const floor = pic(() => [60, 60, 60]);
    const sun = new Float32Array(W * H).map((_, p) => (p % W < 10 ? 1 : 0));
    const mask = new Float32Array(W * H).fill(1);
    const lit = inSun(exposed(floor, SUN_EXPOSURE), sun, [mask]);
    const i = (3 * W + 2) * 4, j = (3 * W + 15) * 4;
    expect(lit.data[j]).toBe(Math.round(60 * SUN_EXPOSURE)); // shade: exposed down
    expect(lit.data[i]).toBeGreaterThan(lit.data[j] * 2); // sun: clearly brighter
    expect(lit.data[i]).toBeGreaterThan(lit.data[i + 2]); // warm
    // a white wall in full sun rolls off just short of white instead of clipping flat
    const wall = inSun(exposed(pic(() => [230, 230, 230]), SUN_EXPOSURE), sun, [mask]);
    expect(wall.data[i + 2]).toBeGreaterThan(240);
    const none = inSun(floor, sun, [undefined]);
    expect(Array.from(none.data)).toEqual(Array.from(floor.data)); // not a surface (a door): untouched
  });
});
