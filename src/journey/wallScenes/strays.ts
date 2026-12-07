/**
 * Checks an AI-made empty room for things that aren't in the plan. The empty room must be only the bare wall (with
 * its door and windows), the skirting and the floor: everything standing or hanging comes from the piece library.
 * The picture AI sometimes paints in a curtain, a painting, a shelf or a piece of furniture anyway; such a thing
 * then sits in every picture of the wall and can't be swapped or taken away.
 *
 * The wall is smooth paint in soft light, and the floor one even material: on a small copy of the picture (wood
 * grain and paint texture averaged away), a patch clearly unlike the surface round it is a thing, unless it is only
 * the surface brighter or darker (a shadow) or, on the wall, washed out towards white (a streak of sun): so a white or
 * grey thing on the wall can slip through. Doors and windows
 * (from the 3D room's id render), the floor line and the picture's edge are left out. Pure, so it runs in tests.
 */
import type { Rgba } from "./layers";

/** What a stray thing is: where (px of the picture) and how big (share of the picture). */
export type Stray = { x0: number; y0: number; x1: number; y1: number; share: number; on: "wall" | "floor" };

const CELL = 160; // width of the small copy, in cells

/**
 * Patches on the wall or floor of `img` that are unlike their surroundings, biggest first. `ids` is the 3D room's id
 * render of this view (same size or any size: read by position), `keys[i - 1]` the id of value i; `floorTop` the
 * row (px) where the floor begins.
 */
export function strayThings(img: Rgba, ids: { data: ArrayLike<number>; keys: string[]; width: number; height: number }, floorTop: number): Stray[] {
  const { width: W, height: H } = img;
  const cw = Math.min(CELL, W), cs = W / cw, ch = Math.max(1, Math.round(H / cs));
  // the small copy: each cell the mean colour of its pixels
  const small = new Float32Array(cw * ch * 3);
  for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
    const x0 = Math.floor(cx * cs), x1 = Math.max(x0 + 1, Math.floor((cx + 1) * cs)), y0 = Math.floor(cy * cs), y1 = Math.min(H, Math.max(y0 + 1, Math.floor((cy + 1) * cs)));
    const s = [0, 0, 0];
    let n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * W + x) * 4; s[0] += img.data[i]; s[1] += img.data[i + 1]; s[2] += img.data[i + 2]; n++; }
    for (let c = 0; c < 3; c++) small[(cy * cw + cx) * 3 + c] = s[c] / Math.max(1, n);
  }
  // what each cell is: wall, floor, or left out (door, window, edges, the floor line)
  const kind = new Uint8Array(cw * ch); // 0 left out, 1 wall, 2 floor
  const fCell = floorTop / cs;
  const opening = (k: string) => k === "doors" || k.startsWith("window-");
  for (let cy = 0; cy < ch; cy++) for (let cx = 0; cx < cw; cx++) {
    if (cx < 2 || cy < 2 || cx >= cw - 2 || cy >= ch - 2 || Math.abs(cy + 0.5 - fCell) < 3) continue;
    // near a door or window (3 cells round it): left out
    let near = false;
    for (let dy = -3; dy <= 3 && !near; dy++) for (let dx = -3; dx <= 3; dx++) {
      const xx = Math.min(ids.width - 1, Math.max(0, Math.round(((cx + dx + 0.5) * cs * ids.width) / W))), yy = Math.min(ids.height - 1, Math.max(0, Math.round(((cy + dy + 0.5) * cs * ids.height) / H)));
      const v = ids.data[yy * ids.width + xx];
      if (v && opening(ids.keys[v - 1] ?? "")) { near = true; break; }
    }
    if (!near) kind[cy * cw + cx] = cy + 0.5 < fCell ? 1 : 2;
  }
  // a cell unlike its surface: each surface's colour as a smooth curve over the picture (quadratic in x and y: the
  // light's falloff), fitted robustly (cells far off the curve are left out and it is fitted again), then compared
  const odd = new Uint8Array(cw * ch);
  for (const k of [1, 2]) {
    const cells: number[] = [];
    for (let p = 0; p < kind.length; p++) if (kind[p] === k) cells.push(p);
    if (cells.length < 30) continue;
    const limit = k === 1 ? WALL_LIMIT : FLOOR_LIMIT;
    const f = (p: number) => { const x = (p % cw) / cw - 0.5, y = Math.floor(p / cw) / ch - 0.5; return [1, x, y, x * x, y * y, x * y]; };
    let use = cells, model: number[][] = [];
    for (let it = 0; it < 4; it++) {
      model = [0, 1, 2].map((c) => fit(use.map(f), use.map((p) => small[p * 3 + c])));
      const off = (p: number) => { const v = f(p); return Math.max(...[0, 1, 2].map((c) => Math.abs(small[p * 3 + c] - v.reduce((t, x, i) => t + x * model[c][i], 0)))); };
      const keep = cells.filter((p) => off(p) <= limit * (it < 2 ? 1.5 : 1));
      if (keep.length < 30) break;
      use = keep;
    }
    for (const p of cells) {
      const v = f(p), e = [0, 1, 2].map((c) => v.reduce((t, x, i) => t + x * model[c][i], 0)), a = [0, 1, 2].map((c) => small[p * 3 + c]);
      const d = Math.max(...[0, 1, 2].map((c) => Math.abs(a[c] - e[c])));
      if (d <= limit) continue;
      // only light: the surface's own colour, brighter or darker (a shadow), and on the wall also washed out
      // towards white (a streak of sun), is not a thing
      if (onlyLight(a, e, k === 1)) continue;
      odd[p] = k;
    }
  }
  // joined patches, big enough to be a thing (0.4% of the picture)
  const seen = new Uint8Array(cw * ch), out: Stray[] = [];
  for (let p0 = 0; p0 < odd.length; p0++) {
    if (!odd[p0] || seen[p0]) continue;
    const stack = [p0], on = odd[p0];
    seen[p0] = 1;
    let n = 0, x0 = cw, y0 = ch, x1 = 0, y1 = 0;
    while (stack.length) {
      const p = stack.pop()!, x = p % cw, y = (p - x) / cw;
      n++; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1);
      for (const q of [x > 0 ? p - 1 : -1, x < cw - 1 ? p + 1 : -1, y > 0 ? p - cw : -1, y < ch - 1 ? p + cw : -1]) if (q >= 0 && !seen[q] && odd[q] === on) { seen[q] = 1; stack.push(q); }
    }
    const share = n / (cw * ch);
    if (share >= MIN_SHARE) out.push({ x0: Math.round(x0 * cs), y0: Math.round(y0 * cs), x1: Math.round(x1 * cs), y1: Math.round(y1 * cs), share, on: on === 1 ? "wall" : "floor" });
  }
  return out.sort((a, b) => b.share - a.share);
}
/** `a` is `e` lit differently: k·e (+ an even grey t on the wall, sunlight washing it out), within LIGHT_ONLY. */
function onlyLight(a: number[], e: number[], wall: boolean): boolean {
  let best = Infinity;
  for (let k = 0.5; k <= 1.6; k += 0.02) {
    const t = wall ? Math.max(-20, Math.min(110, (a[0] - k * e[0] + a[1] - k * e[1] + a[2] - k * e[2]) / 3)) : 0;
    best = Math.min(best, Math.max(...[0, 1, 2].map((c) => Math.abs(a[c] - k * e[c] - t))));
  }
  return best <= LIGHT_ONLY;
}
/** Least squares: the weights of the features `X` (rows) that best give `y`. */
function fit(X: number[][], y: number[]): number[] {
  const n = X[0]?.length ?? 0, A = Array.from({ length: n }, () => new Array(n + 1).fill(0));
  X.forEach((row, r) => { for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) A[i][j] += row[i] * row[j]; A[i][n] += row[i] * y[r]; } });
  for (let i = 0; i < n; i++) A[i][i] += 1e-6;
  for (let i = 0; i < n; i++) {
    let piv = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[piv][i])) piv = r;
    [A[i], A[piv]] = [A[piv], A[i]];
    for (let r = 0; r < n; r++) if (r !== i && A[i][i]) { const k = A[r][i] / A[i][i]; for (let c = i; c <= n; c++) A[r][c] -= k * A[i][c]; }
  }
  return A.map((row, i) => (row[i] ? row[n] / row[i] : 0));
}
/** How unlike its surface a cell must be (max channel, 0–255): paint in soft light varies little, wood more. */
const WALL_LIMIT = 34, FLOOR_LIMIT = 46;
/** How far from the surface's colour, evenly brightened or darkened, a cell may be and still be only light. */
const LIGHT_ONLY = 12;
const MIN_SHARE = 0.004;
