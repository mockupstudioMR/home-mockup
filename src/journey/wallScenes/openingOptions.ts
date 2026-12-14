/**
 * Door and window options without the image AI (library walls): the door, or the window's frames, recoloured on the
 * empty room itself (dyeSurface keeps its light and shading). The options are the ones wallScenes/items.ts offers,
 * by name: a door painted another colour or in natural wood, window frames in black metal or in wood.
 *
 * Pure functions on raw RGBA pixels, so they run in the browser and in tests alike.
 */
import type { Rgba } from "./layers";
import { dyeSurface } from "./wallPaint";

const BLACK_METAL = "#232323";
/** A colour named in an option ("… (#A07850)") or by its words. */
function colourOf(name: string, target: string, wood: string): string | null {
  const hex = /#[0-9a-f]{6}/i.exec(target)?.[0];
  if (hex) return hex;
  if (/black/i.test(name)) return BLACK_METAL;
  if (/wood|oak|walnut/i.test(name)) return wood;
  return null;
}

/**
 * The window's frames and sill inside its outline: the light, nearly colourless pixels (white frames), not the glass
 * or the view through it (sky, trees, a building), which a recolour must never touch.
 */
export function frameMask(img: Rgba, window: Float32Array): Float32Array {
  const out = new Float32Array(window.length), d = img.data;
  for (let p = 0; p < out.length; p++) {
    if (window[p] < 0.5) continue;
    const i = p * 4, mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
    if (mx > 150 && mx - mn < 22) out[p] = 1;
  }
  return out;
}

/**
 * The door's own paint inside its outline: pixels near the door's main colour (its median, by chroma; brightness may
 * vary with its light and panels), not its glass or the view through it. Dyed whole, a half-glass door's garden came
 * out tinted the door's colour, and its pale reflections in blotches.
 */
export function doorPaintMask(img: Rgba, door: ArrayLike<number>): Float32Array {
  const out = new Float32Array(door.length), d = img.data;
  const ch = (i: number) => { const t = d[i] + d[i + 1] + d[i + 2] + 1; return [d[i] / t, d[i + 1] / t, t]; };
  const rs: number[] = [], gs: number[] = [];
  for (let p = 0; p < door.length; p += 3) if (door[p] >= 0.5) { const [r, g] = ch(p * 4); rs.push(r); gs.push(g); }
  if (!rs.length) return out;
  const med = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1], r0 = med(rs), g0 = med(gs);
  for (let p = 0; p < door.length; p++) {
    if (door[p] < 0.5) continue;
    const [r, g, t] = ch(p * 4);
    if (t > 60 && Math.abs(r - r0) < 0.015 && Math.abs(g - g0) < 0.015) out[p] = 1;
  }
  // only paint joined to the door's outer edge: pale spots of the view through the glass match the paint's colour
  // too, but are islands inside the glass (they were dyed as blotches)
  const W = img.width, keep = new Uint8Array(out.length), stack: number[] = [];
  for (let p = 0; p < out.length; p++) {
    if (!out[p]) continue;
    const x = p % W, edge = x === 0 || x === W - 1 || !(door[p - 1] >= 0.5) || !(door[p + 1] >= 0.5) || !(door[p - W] >= 0.5) || !(door[p + W] >= 0.5);
    if (edge) { keep[p] = 1; stack.push(p); }
  }
  while (stack.length) {
    const p = stack.pop()!, x = p % W;
    for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W]) if (q >= 0 && q < out.length && out[q] && !keep[q]) { keep[q] = 1; stack.push(q); }
  }
  return Float32Array.from(keep);
}

/** The empty room with the door or window recoloured to an option, or null when the option names no colour. */
export function openingOption(img: Rgba, mask: Float32Array, id: string, option: { name: string; target: string }, wood: string): Rgba | null {
  const hex = colourOf(option.name, option.target, wood);
  if (!hex) return null;
  return dyeSurface(img, id.startsWith("window-") ? frameMask(img, mask) : doorPaintMask(img, mask), hex);
}
