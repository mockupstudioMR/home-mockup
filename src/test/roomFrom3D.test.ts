import { describe, expect, it } from "vitest";
import { floorStyleFor, floorStyleOf, isTextureUsable, laid, lightOn, lit, tiled } from "@/journey/wallScenes/roomFrom3D";
import { parseSurfaceKey, pickSurface, surfaceKey, type SurfaceAsset } from "@/journey/library/surfaceLibrary";
import type { Rgba } from "@/journey/wallScenes/layers";

const W = 40, H = 20;
const flat = (v: number[]): Rgba => { const d = new Uint8ClampedArray(W * H * 4); for (let p = 0; p < W * H; p++) d.set(v, p * 4); return { data: d, width: W, height: H }; };

describe("the empty room from the 3D room and the surface library (no AI)", () => {
  it("a texture is tiled at the wall's scale: one picture per tile, repeating", () => {
    const tex: Rgba = { data: new Uint8ClampedArray(2 * 1 * 4), width: 2, height: 1 };
    tex.data.set([255, 0, 0, 255, 0, 0, 255, 255]); // left half red, right half blue
    const mask = new Float32Array(W * H).fill(1);
    const out = tiled(tex, mask, W, H, 10);
    const at = (x: number) => Array.from(out.data.slice(x * 4, x * 4 + 3));
    expect(at(2)).toEqual([255, 0, 0]); expect(at(7)).toEqual([0, 0, 255]); expect(at(12)).toEqual([255, 0, 0]); // repeats every 10 px
  });
  it("takes the 3D room's light, relative to the middle of the surface", () => {
    const pass = flat([200, 200, 200, 255]);
    for (let p = 0; p < W * H; p++) if (p % W < 10) pass.data.set([100, 100, 100, 255], p * 4); // the left quarter in shade
    const mask = new Float32Array(W * H).fill(1);
    const light = lightOn(pass, mask);
    expect(light[20]).toBeCloseTo(1, 2); expect(light[5]).toBeCloseTo(0.6, 2); // shades, never below 0.6 or above 1.15
    const out = lit(flat([200, 180, 160, 255]), light, mask);
    expect(out.data[5 * 4]).toBe(120); expect(out.data[20 * 4]).toBe(200);
  });
  it("lays a surface only where it is", () => {
    const mask = new Float32Array(W * H); mask[3] = 1;
    const out = laid(flat([0, 0, 0, 255]), flat([9, 9, 9, 255]), mask);
    expect(out.data[3 * 4]).toBe(9); expect(out.data[4 * 4]).toBe(0);
  });
  it("picks floor styles by the room's colour and by the option's name", () => {
    expect(floorStyleFor("#3A2A20")).toBe("walnut-planks"); expect(floorStyleFor("#E6D8C3")).toBe("light-oak"); expect(floorStyleFor("#A88A66")).toBe("oak-planks");
    expect(floorStyleOf("Herringbone parquet")).toBe("herringbone"); expect(floorStyleOf("Light oak planks")).toBe("light-oak"); expect(floorStyleOf("Marble")).toBeNull();
  });
  it("surface keys and choosing an approved style", () => {
    expect(parseSurfaceKey(surfaceKey("door", "panel"))).toEqual({ kind: "door", style: "panel" });
    expect(parseSurfaceKey("surface:door:nonsense")).toBeNull(); expect(parseSurfaceKey("sofa:straight:0")).toBeNull();
    const a = (kind: SurfaceAsset["kind"], style: string, approved = true): SurfaceAsset => ({ kind, style, pieceUrl: "p", referenceUrl: "r", approved });
    const all = [a("floor", "oak-planks", false), a("floor", "herringbone"), a("door", "flush")];
    expect(pickSurface(all, "floor", "oak-planks")?.style).toBe("herringbone"); // the wanted one isn't approved: another
    expect(pickSurface(all, "door", "panel")?.style).toBe("flush");
    expect(pickSurface(all, "window")).toBeNull();
  });
});

describe("a texture is a picture that fills its square", () => {
  it("one with see-through parts (made as a furniture piece) is never laid", () => {
    expect(isTextureUsable(flat([180, 150, 120, 255]))).toBe(true);
    const piece = flat([180, 150, 120, 255]);
    for (let p = 0; p < W * H; p++) if (p % W < 10) piece.data[p * 4 + 3] = 0;
    expect(isTextureUsable(piece)).toBe(false);
  });
});
