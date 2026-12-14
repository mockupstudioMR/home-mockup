import { describe, expect, it } from "vitest";
import { MATERIAL_KINDS, materialLook, upholsteryMask } from "@/journey/library/materials";
import { fillInward } from "@/journey/library/compose";
import { shadeOwnGaps } from "@/journey/wallScenes/layerAlgorithm";
import type { Rgba } from "@/journey/wallScenes/layers";

/** Materials (steps 2 and 6) and the shadow gaps round a real piece (step 5): what made library walls look artificial. */
const K = (k: (typeof MATERIAL_KINDS)[number]) => MATERIAL_KINDS.indexOf(k);
const flat = (W: number, H: number, v: (x: number, y: number) => number[]): Rgba => {
  const r: Rgba = { data: new Uint8ClampedArray(W * H * 4), width: W, height: H };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) r.data.set([...v(x, y), 255], (y * W + x) * 4);
  return r;
};

describe("each part of a piece answers the light as its material does", () => {
  const W = 6, H = 6, ones = new Float32Array(W * H).fill(1);
  it("wood's grain is brought out, never across into another material", () => {
    const grain = flat(W, H, (x) => (x % 2 ? [130, 100, 70] : [110, 80, 50]));
    const wood = new Uint8Array(W * H).fill(K("wood"));
    const out = materialLook(grain, ones, wood).data;
    expect(out[(2 * W + 3) * 4] - out[(2 * W + 2) * 4]).toBeGreaterThan(20); // was 20 apart
    const glass = new Uint8Array(W * H).fill(K("glass"));
    expect(Array.from(materialLook(grain, ones, glass).data)).toEqual(Array.from(grain.data));
  });
  it("leather catches a highlight where the light glances off it; velvet sheens at its grazing edges", () => {
    const grey = flat(1, 1, () => [100, 100, 100]), one = new Float32Array([1]);
    const facing = [0, 0, 1], light = [0, 0, 1] as const;
    expect(materialLook(grey, one, [K("leather")], { normals: facing, light }).data[0]).toBeGreaterThan(140);
    const edgeOn = [0.97, 0, 0.24];
    expect(materialLook(grey, one, [K("velvet")], { normals: edgeOn, light }).data[0]).toBeGreaterThan(materialLook(grey, one, [K("velvet")], { normals: facing, light }).data[0]);
  });
  it("a part facing down catches the floor's colour", () => {
    const grey = flat(1, 1, () => [128, 128, 128]);
    const out = materialLook(grey, new Float32Array([1]), [K("paint")], { normals: [0, -1, 0], light: [0, 1, 0], floor: [200, 120, 60] }).data;
    expect(out[0]).toBeGreaterThan(out[2]);
  });
  it("only upholstery is dyed: never a grey part the 3D room says is metal or wood", () => {
    const grey = flat(2, 1, () => [160, 160, 158]);
    expect(Array.from(upholsteryMask(grey, new Float32Array([1, 1]), [K("linen"), K("metal")]))).toEqual([1, 0]);
  });
});

describe("no pale ghost of the 3D shape round a real piece", () => {
  it("its own shadow is carried into its 3D outline from round it", () => {
    // a 21 × 21 room shaded 100 round a 1-pixel 3D outline in the middle that the 3D render left at 255 (and its
    // anti-aliased edge round it)
    const W = 21, H = 21, cast = new Uint8Array(W * H).fill(100), own = new Uint8Array(W * H), c = 10 * W + 10;
    for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) cast[c + dy * W + dx] = 255;
    own[c] = 1;
    const v = fillInward(cast, own, W, H);
    expect(v[c]).toBeLessThan(140); // shaded nearly as round it (a ghost neither pale nor dark)
    expect(v[c]).toBeGreaterThan(100);
    expect(v[0]).toBe(100);
  });
  it("the other pieces' shadows go back where its picture leaves its 3D outline open", () => {
    const W = 3, H = 1, ids = { data: new Uint16Array([1, 1, 2]), keys: ["chair", "sideboard"] };
    const layer = { colour: flat(W, H, () => [0, 0, 0]), alpha: new Float32Array([1, 0, 0]), shadow: flat(W, H, () => [255, 255, 255]) };
    layer.shadow.data.set([0, 0, 0], 0);
    const sh = shadeOwnGaps(layer, { ids, id: "chair", isStanding: () => true }, [new Uint8Array([120, 120, 120])]).data;
    expect(sh[0]).toBe(0); // the chair itself
    expect(sh[4]).toBe(120); // its outline, not its picture: the sideboard's shadow is back
    expect(sh[8]).toBe(255); // not its outline
  });
});
