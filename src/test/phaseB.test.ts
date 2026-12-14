import { describe, expect, it } from "vitest";
import { MATERIAL_KINDS, dyeMaterial, materialDetail, type DetailMap } from "@/journey/library/materials";
import { shrinkTo } from "@/journey/wallScenes/roomFrom3D";
import type { Rgba } from "@/journey/wallScenes/layers";

/** Phase B of the hyperreal plan (14 Dec 2026): fabrics dyed as fabric, real textures at real size, no moiré. */
const K = (k: (typeof MATERIAL_KINDS)[number]) => MATERIAL_KINDS.indexOf(k);
const img = (W: number, H: number, f: (x: number, y: number) => number[]): Rgba => {
  const r: Rgba = { data: new Uint8ClampedArray(W * H * 4), width: W, height: H };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) r.data.set([...f(x, y), 255], (y * W + x) * 4);
  return r;
};

describe("phase B", () => {
  it("dyed velvet: its shade deeper and richer than linen's, its seams dyed too (not black lines)", () => {
    const W = 60, H = 20;
    // a grey cushion lit from the left (light → shade), a dark seam at x 30
    const grey = img(W, H, (x) => (x === 30 ? [50, 50, 50] : [220 - x * 1.5, 218 - x * 1.5, 214 - x * 1.5]));
    const alpha = new Float32Array(W * H).fill(1);
    const velvet = dyeMaterial(grey, alpha, "#1F6A4A", new Uint8Array(W * H).fill(K("velvet"))).data;
    const linen = dyeMaterial(grey, alpha, "#1F6A4A", new Uint8Array(W * H).fill(K("linen"))).data;
    const at = (d: Uint8ClampedArray, x: number) => Array.from(d.slice((10 * W + x) * 4, (10 * W + x) * 4 + 3));
    const range = (d: Uint8ClampedArray) => at(d, 2)[1] - at(d, 57)[1];
    expect(range(velvet)).toBeGreaterThan(range(linen)); // velvet's light and shade reach further
    const seam = at(velvet, 30);
    expect(seam[1]).toBeGreaterThan(seam[0]); // green, not grey-black
  });
  it("a material's texture is laid at its real size, the same wherever the piece stands on the screen", () => {
    const W = 40, H = 2, tex = img(4, 4, (x) => [128, 128, x % 2 ? 200 : 56]); // tone stripes, 4 a repeat
    const maps = { linen: { img: tex, metres: 0.4, relief: 0, tone: 0.5 } as DetailMap };
    const colour = img(W, H, () => [100, 100, 100]);
    const pos = new Float32Array(W * H * 3);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) pos.set([x * 0.01, 0.5 - y * 0.01, 1], (y * W + x) * 3); // 1 cm a pixel, facing the camera
    const out = materialDetail(colour, new Float32Array(W * H).fill(1), new Uint8Array(W * H).fill(K("linen")), pos, maps).data;
    // one stripe pair is 0.4 m / 2 = 20 px wide: pixels 20 apart match
    expect(Math.abs(out[3 * 4] - out[23 * 4])).toBeLessThan(6);
    expect(Math.max(...Array.from({ length: 38 }, (_, x) => out[x * 4]))).toBeGreaterThan(Math.min(...Array.from({ length: 38 }, (_, x) => out[x * 4])) + 10);
  });
  it("a texture shown smaller than it is is averaged down first (no moiré)", () => {
    const stripes = img(64, 64, (x) => (x % 2 ? [255, 255, 255] : [0, 0, 0]));
    const s = shrinkTo(stripes, 8, 8);
    expect(s.width).toBe(8);
    expect(Math.abs(s.data[0] - 128)).toBeLessThan(2);
  });
});
