import { describe, expect, it } from "vitest";
import { relightBySurface } from "@/journey/library/compose";
import { LIB_LIGHT } from "@/journey/library/pieceLibrary";
import type { Rgba } from "@/journey/wallScenes/layers";

/**
 * Step 6 of the layer algorithm: a library piece comes lit by the studio's light from the upper left; on a wall whose
 * daylight comes from the right, its right side must be the bright one. Layer benchmark, realistic: colour error
 * 4.0 → 2.5, every wall better (13 Dec 2026).
 */
const W = 2, H = 1;
// two pixels of one grey piece: the left one faces left, the right one faces right (both a little towards the camera)
const piece: Rgba = { data: new Uint8ClampedArray([150, 150, 150, 255, 150, 150, 150, 255]), width: W, height: H };
const alpha = new Float32Array([1, 1]);
const s = Math.SQRT1_2, normals = new Float32Array([-s, 0, s, s, 0, s]);
const fromRight = [0.8, 0.3, 0.52] as const;

describe("a library piece relit from the studio's light to the room's, surface by surface", () => {
  it("the side facing the room's light gets brighter, the side facing the studio's light darker", () => {
    const out = relightBySurface(piece, alpha, normals, LIB_LIGHT, fromRight);
    expect(out.data[0]).toBeLessThan(150);
    expect(out.data[4]).toBeGreaterThan(150);
  });
  it("the same light in and out changes nothing", () => {
    expect(Array.from(relightBySurface(piece, alpha, normals, LIB_LIGHT, LIB_LIGHT).data)).toEqual(Array.from(piece.data));
  });
  it("never more than 1.4× or less than 0.7×, and pixels with no surface direction keep their colour", () => {
    const harsh = relightBySurface(piece, alpha, normals, [1, 0, 0], [-1, 0, 0], 0);
    expect(harsh.data[0]).toBe(Math.round(150 * 1.4));
    expect(harsh.data[4]).toBe(Math.round(150 * 0.7));
    expect(Array.from(relightBySurface(piece, alpha, new Float32Array(6), LIB_LIGHT, fromRight).data)).toEqual(Array.from(piece.data));
  });
});
