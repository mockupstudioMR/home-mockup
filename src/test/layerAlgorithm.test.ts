import { describe, expect, it } from "vitest";
import { LAYER_ALGORITHM, pieceLayer } from "@/journey/wallScenes/layerAlgorithm";
import { fromDegrees, isCustomLight, lightInWords, lightLevel, lightTint, lightVector, resolveLight, sunColour } from "@/journey/showroom3d/roomLight";
import { relightBySurface } from "@/journey/library/compose";
import { LIB_LIGHT } from "@/journey/library/pieceLibrary";
import type { Rgba } from "@/journey/wallScenes/layers";

/** Monica's 7-step layer algorithm: step 1's configurable light, and one piece through steps 2, 4, 5 and 6. */
describe("step 1: the room's light, configurable", () => {
  it("defaults to daylight from the window, unchanged for walls made before", () => {
    const l = resolveLight(undefined, [0.6, 0.8]);
    expect(l).toMatchObject({ preset: "window", from: [0.6, 0.8], heightDeg: 22, strength: 1 });
    expect(isCustomLight(undefined)).toBe(false);
    expect(isCustomLight({ preset: "window" })).toBe(false);
    expect(isCustomLight({ preset: "evening" })).toBe(true);
  });
  it("morning, midday and evening come in through the window, low and warm to high and white", () => {
    const m = resolveLight({ preset: "morning" }, [1, 0]), d = resolveLight({ preset: "midday" }, [1, 0]), e = resolveLight({ preset: "evening" }, [1, 0]);
    expect(e.heightDeg).toBeLessThan(m.heightDeg);
    expect(m.heightDeg).toBeLessThan(d.heightDeg);
    for (const l of [m, d, e]) expect(l.from).toEqual([1, 0]);
    expect(e.fill).toBeLessThan(1);
    expect(sunColour(7)).toBe("#FFB77D");
    expect(sunColour(60)).toBe("#FFF6EA");
  });
  it("my own: any side, height and strength, kept within bounds", () => {
    expect(fromDegrees(0)).toEqual([0, -1]); // from wall A's side
    expect(fromDegrees(90)).toEqual([1, 0]); // wall B
    expect(fromDegrees(180)).toEqual([0, 1]); // wall C
    const l = resolveLight({ preset: "custom", fromDeg: 270, heightDeg: 120, strength: 9 }, null);
    expect(l.from).toEqual([-1, 0]);
    expect(l.heightDeg).toBe(80);
    expect(l.strength).toBe(1.8);
    const v = lightVector(resolveLight({ preset: "custom", fromDeg: 90, heightDeg: 30 }, null));
    expect(v[0]).toBeCloseTo(Math.cos(Math.PI / 6), 5);
    expect(v[1]).toBeCloseTo(0.5, 5);
  });
  it("brings its colour and brightness: an evening sun is warm and dimmer, the usual daylight is level 1", () => {
    const e = resolveLight({ preset: "evening" }, null), t = lightTint(e);
    expect(0.299 * t[0] + 0.587 * t[1] + 0.114 * t[2]).toBeCloseTo(1, 5);
    expect(t[0]).toBeGreaterThan(t[2]);
    expect(lightLevel(resolveLight(undefined, null))).toBeCloseTo(1, 5);
    expect(lightLevel(e)).toBeLessThan(1);
    // a grey surface facing the evening sun turns warm
    const grey: Rgba = { data: new Uint8ClampedArray([128, 128, 128, 255]), width: 1, height: 1 };
    const warm = relightBySurface(grey, new Float32Array([1]), [0, 0, 1], [0, 0, 1], [0, 0, 1], 0.6, t).data;
    expect(warm[0]).toBeGreaterThan(warm[2]);
  });
  it("is put in words for the AI finish (step 7), as the wall's camera sees it", () => {
    expect(lightInWords(resolveLight({ preset: "evening" }, null), [-0.8, 0.2, 0.5])).toBe("very low orange evening sun from the left");
    expect(lightInWords(resolveLight(undefined, null), [0.1, 0.4, 0.9])).toBe("soft diffused window light from in front");
  });
});

describe("one piece through the layer algorithm", () => {
  const W = 40, H = 30;
  const src: Rgba = { data: new Uint8ClampedArray(10 * 10 * 4), width: 10, height: 10 };
  for (let i = 0; i < 100; i++) src.data.set([150, 150, 150, 255], i * 4);
  const target = { x0: 10, y0: 10, x1: 20, y1: 20 };
  it("names all seven steps", () => {
    expect(LAYER_ALGORITHM.map((s) => s.step)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
  it("places it at its size (4), colours it (2), lights it by the room (6), shadows it (5), keeps it off the piece in front (4)", () => {
    // the room's light from the right; every pixel of the piece faces right; a piece stands in front of its left half
    const normals = new Float32Array(W * H * 3);
    for (let p = 0; p < W * H; p++) normals.set([0.8, 0, 0.6], p * 3);
    const ids = { data: new Uint16Array(W * H), keys: ["me", "front"] };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) ids.data[y * W + x] = x < 15 ? 2 : 1;
    const own = new Uint8Array(W * H);
    for (let y = 10; y < 20; y++) for (let x = 10; x < 20; x++) own[y * W + x] = 1;
    const r = pieceLayer({ src, target, W, H, outline: own, colourTo: "#AA3344", light: { normals, light: [0.8, 0.3, 0.52], studio: LIB_LIGHT }, order: { ids, id: "me", isStanding: () => true, own }, stages: true });
    expect(r.stages.map((s) => s.step)).toEqual([4, 2, 6, 5, 4]);
    // placed: exactly its box
    expect(r.stages[0].layer.alpha.reduce((n, a) => n + a, 0)).toBe(100);
    // coloured: reddish
    const at = (l: Rgba, x: number, y: number) => Array.from(l.data.slice((y * W + x) * 4, (y * W + x) * 4 + 3));
    const c2 = at(r.stages[1].layer.colour, 17, 15);
    expect(c2[0]).toBeGreaterThan(c2[2]);
    // lit: brighter than before (it faces the room's light, away from the studio's)
    expect(at(r.stages[2].layer.colour, 17, 15)[0]).toBeGreaterThan(c2[0]);
    // shadowed: dark under the piece
    expect(r.stages[3].layer.shadow.data[(15 * W + 17) * 4]).toBeLessThan(40);
    // kept off the piece in front: its left half is gone
    expect(r.alpha[15 * W + 12]).toBe(0);
    expect(r.alpha[15 * W + 17]).toBe(1);
  });
});
