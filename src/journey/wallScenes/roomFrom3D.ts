/**
 * The empty room of a library wall without the image AI: the 3D room's own view, with the surface library's
 * ready-made layers laid in it (library/surfaceLibrary.ts) at the room's scale and in the 3D room's light:
 *   - the wall: its finish texture tiled across the wall at the wall's scale (one picture = its tileCm), in the
 *     wall's colour (white by default: colours are repainted on it as before);
 *   - the floor: its texture laid through the wall's 3D camera (scene.ts renderFloorOption), in the room's floor
 *     colour for its main option;
 *   - doors and windows: their library pictures scaled into their boxes of the 3D view, like furniture pieces.
 * The light (falloff along the wall, the darker floor by the wall, corners) is the 3D room's own (scene.ts
 * renderLightPass), relative to the middle of each surface. Pure functions here, so they run in tests too.
 */
import type { Rgba } from "./layers";
import { dyeSurface } from "./wallPaint";

const lum = (d: ArrayLike<number>, i: number) => d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;

/**
 * A floor or wall texture is a photograph that fills its square. One with see-through parts isn't a texture: it was
 * made as a furniture piece (on transparency), which tiled across a wall shows as rows of black-edged shapes. Such a
 * picture is never laid (the 3D room's own drawing shows instead) and the admin is told to remake it.
 */
export function isTextureUsable(tex: Rgba): boolean {
  let clear = 0;
  const n = tex.width * tex.height;
  for (let p = 0; p < n; p += 4) if (tex.data[p * 4 + 3] < 250) clear++;
  return clear < (n / 4) * 0.01;
}

/** The light on a surface (`mask`), 1 at its middle brightness: from the 3D room's all-white light pass. */
export function lightOn(pass: Rgba, mask: Float32Array): Float32Array {
  const ls: number[] = [];
  for (let p = 0; p < mask.length; p += 3) if (mask[p] >= 0.5) ls.push(lum(pass.data, p * 4));
  ls.sort((a, b) => a - b);
  const mid = Math.max(1, ls.length ? ls[ls.length >> 1] : 255);
  const out = new Float32Array(mask.length).fill(1);
  // within 0.6–1.15 of its middle: the light only shades a surface (falloff, a corner), it never burns one out
  for (let p = 0; p < mask.length; p++) if (mask[p] >= 0.5) out[p] = Math.min(1.15, Math.max(0.6, lum(pass.data, p * 4) / mid));
  return out;
}

/**
 * A texture tiled across `mask` of a W × H picture: one texture picture covers `tilePx` × `tileHpx` pixels (the wall's
 * scale; less high than wide when the camera looks down at it), starting at (x0, y0).
 */
export function tiled(tex: Rgba, mask: Float32Array, W: number, H: number, tilePx: number, tileHpx = tilePx, x0 = 0, y0 = 0): Rgba {
  const out: Rgba = { data: new Uint8ClampedArray(W * H * 4), width: W, height: H };
  const tw = tex.width, th = tex.height;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x;
    if (mask[p] < 0.5) continue;
    const u = ((((x - x0) / tilePx) % 1) + 1) % 1, v = ((((y - y0) / tileHpx) % 1) + 1) % 1;
    const j = (Math.min(th - 1, Math.floor(v * th)) * tw + Math.min(tw - 1, Math.floor(u * tw))) * 4, i = p * 4;
    out.data[i] = tex.data[j]; out.data[i + 1] = tex.data[j + 1]; out.data[i + 2] = tex.data[j + 2]; out.data[i + 3] = 255;
  }
  return out;
}

/** `img` in the given light (multiplied), where `mask` is. */
export function lit(img: Rgba, light: Float32Array, mask: Float32Array): Rgba {
  const out: Rgba = { data: new Uint8ClampedArray(img.data), width: img.width, height: img.height };
  for (let p = 0; p < light.length; p++) if (mask[p] >= 0.5) for (let c = 0; c < 3; c++) out.data[p * 4 + c] = img.data[p * 4 + c] * light[p];
  return out;
}

/** `layer` laid into `base` where `mask` is (a whole surface: no blending, its edge is the 3D view's). */
export function laid(base: Rgba, layer: Rgba, mask: Float32Array): Rgba {
  const out: Rgba = { data: new Uint8ClampedArray(base.data), width: base.width, height: base.height };
  for (let p = 0; p < mask.length; p++) if (mask[p] >= 0.5) { const i = p * 4; out.data[i] = layer.data[i]; out.data[i + 1] = layer.data[i + 1]; out.data[i + 2] = layer.data[i + 2]; }
  return out;
}

/** A surface texture in a colour, keeping its grain and pattern (dyeSurface): the main floor in the room's floor colour. */
export const inColour = (img: Rgba, mask: Float32Array, hex: string) => dyeSurface(img, mask, hex);

/** The floor style the room's floor colour asks for: dark wood walnut, pale wood light oak, else oak. */
export function floorStyleFor(hex: string): string {
  const n = parseInt(hex.replace("#", "").slice(0, 6), 16), l = ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114;
  return l < 95 ? "walnut-planks" : l > 175 ? "light-oak" : "oak-planks";
}
/** The library floor style for a floor option of wallScenes/items.ts, by its name. */
export function floorStyleOf(name: string): string | null {
  return /herringbone/i.test(name) ? "herringbone" : /light oak/i.test(name) ? "light-oak" : /walnut/i.test(name) ? "walnut-planks" : /tile/i.test(name) ? "stone-tiles" : /concrete/i.test(name) ? "concrete" : null;
}
