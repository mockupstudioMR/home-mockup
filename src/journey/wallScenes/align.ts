/**
 * The AI's empty room lined up with the 3D room it was drawn from. Every piece is placed where the 3D room has it,
 * so if the AI drew the wall's foot (where wall meets floor) higher or lower than the 3D view, every piece floats
 * above the floor or sinks into it. The foot is found on the picture (the lowest strong edge near where the 3D view
 * has it, below the skirting) and the picture is stretched up or down so it lands exactly where the 3D view has it.
 *
 * Pure functions on raw RGBA pixels, so they run in the browser and in tests alike.
 */
import type { Rgba } from "./layers";

/**
 * The row (px) where the picture's wall meets its floor, looked for within `reach` (share of the height) of `expect`;
 * `skip(x)` leaves out columns where something else meets the floor (a door). Null when no clear line is found.
 */
export function floorLineOf(img: Rgba, expect: number, reach = 0.15, skip: (x: number) => boolean = () => false): number | null {
  const { width: W, height: H, data: d } = img;
  const y0 = Math.max(5, Math.round(expect - reach * H)), y1 = Math.min(H - 5, Math.round(expect + reach * H));
  const found: number[] = [];
  for (let x = 2; x < W - 2; x += 3) {
    if (skip(x)) continue;
    // how different the 4 rows above and the 4 below each row are (the mean over 5 columns, so grain doesn't count)
    const score: number[] = [];
    let best = 0;
    for (let y = y0; y < y1; y++) {
      let diff = 0;
      for (let c = 0; c < 3; c++) {
        let a = 0, b = 0;
        for (let k = 1; k <= 4; k++) for (let dx = -2; dx <= 2; dx++) { a += d[((y - k) * W + x + dx) * 4 + c]; b += d[((y + k - 1) * W + x + dx) * 4 + c]; }
        diff = Math.max(diff, Math.abs(a - b) / 20);
      }
      score.push(diff); best = Math.max(best, diff);
    }
    if (best < 18) continue;
    // the lowest strong edge: the skirting's foot, not its top
    for (let i = score.length - 1; i >= 0; i--) if (score[i] >= 0.6 * best && (i === score.length - 1 || score[i] >= score[i + 1]) && (i === 0 || score[i] >= score[i - 1])) { found.push(y0 + i); break; }
  }
  if (found.length < 8) return null;
  found.sort((a, b) => a - b);
  // the middle half must agree (a straight line across the wall), else it isn't the wall's foot
  const q1 = found[Math.floor(found.length * 0.25)], q3 = found[Math.floor(found.length * 0.75)];
  if (q3 - q1 > Math.max(4, H * 0.02)) return null;
  return found[found.length >> 1];
}

/** The picture stretched up or down so that row `from` lands on row `to` (the top and bottom stay where they are). */
export function moveFloorLine(img: Rgba, from: number, to: number): Rgba {
  const { width: W, height: H, data: d } = img;
  const out = new Uint8ClampedArray(d.length);
  for (let y = 0; y < H; y++) {
    const src = y <= to ? (y * from) / Math.max(1, to) : from + ((y - to) * (H - 1 - from)) / Math.max(1, H - 1 - to);
    const s0 = Math.max(0, Math.min(H - 1, Math.floor(src))), s1 = Math.min(H - 1, s0 + 1), f = src - s0;
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4, a = (s0 * W + x) * 4, b = (s1 * W + x) * 4;
      for (let c = 0; c < 4; c++) out[i + c] = d[a + c] * (1 - f) + d[b + c] * f;
    }
  }
  return { data: out, width: W, height: H };
}
