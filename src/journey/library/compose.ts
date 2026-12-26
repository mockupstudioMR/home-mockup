/**
 * A library piece made into a wall's layer (Generator PRO's format: the piece on black, full picture size, and its
 * shadow image), sized and placed by the 3D room, recoloured to the person's moodboard. Pure functions on raw RGBA
 * pixels, so they run in the browser and in tests alike.
 */
import type { PxBox, Rgba } from "../wallScenes/layers";

/** The box round a picture's opaque pixels (alpha from half on), or null. */
export function opaqueBox(img: Rgba): PxBox | null {
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    if (img.data[(y * img.width + x) * 4 + 3] < 128) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 < 0 ? null : { x0, y0, x1: x1 + 1, y1: y1 + 1 };
}

/**
 * The piece's own box: its opaque box without a sparse fringe. An AI piece's edge is rough: stray pixels just outside
 * it make its opaque box 1 px too big on every side, so stretched to its place the piece came out 1 px short all
 * round, the fringe's gaps a ragged rim of room. An outermost row or column less than a third as full as the one
 * inside it is fringe (up to 1 px a side); a real edge (a top, legs, a rounded side) is about as full as the line inside it.
 * Only solid pixels count for the box (see below).
 */
const FRINGE = 0.35;
/** The box round a picture's solid pixels (alpha from 200), or null: without the soft rim round it. */
function solidBox(img: Rgba): PxBox | null {
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
    if (img.data[(y * img.width + x) * 4 + 3] < 200) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 < 0 ? null : { x0, y0, x1: x1 + 1, y1: y1 + 1 };
}
export function coreBox(img: Rgba): PxBox | null {
  // the piece's solid pixels set its box: a soft rim round it (a shadow pool the AI left under the feet, which
  // cleanPiece keeps within 2 px of the piece as if it were anti-aliasing) is not the piece, and counted in, the
  // piece came out squashed up off its floor line, its bottom rows the pool's dark colour
  const b = solidBox(img) ?? opaqueBox(img);
  if (!b) return b;
  const { width: w, data: d } = img;
  const row = (y: number) => { let n = 0; for (let x = b.x0; x < b.x1; x++) if (d[(y * w + x) * 4 + 3] >= 128) n++; return n; };
  const col = (x: number) => { let n = 0; for (let y = b.y0; y < b.y1; y++) if (d[(y * w + x) * 4 + 3] >= 128) n++; return n; };
  const r = { ...b };
  if (b.y1 - b.y0 > 4) { if (row(b.y0) < FRINGE * row(b.y0 + 1)) r.y0++; if (row(b.y1 - 1) < FRINGE * row(b.y1 - 2)) r.y1--; }
  if (b.x1 - b.x0 > 4) { if (col(b.x0) < FRINGE * col(b.x0 + 1)) r.x0++; if (col(b.x1 - 1) < FRINGE * col(b.x1 - 2)) r.x1--; }
  return r;
}

/**
 * A ready-made piece as the picture AI returned it, made safe to place. The AI is asked for the piece alone on a
 * transparent background, lined up with its 3D sketch, but it doesn't always comply: it leaves a soft floor shadow
 * or a patch of floor round the feet, sometimes a rug or a second piece, sometimes no transparency at all (the
 * piece on a black or white backdrop). Placed as it is, all of that is stretched into the piece's box: the piece
 * comes out squashed and carries a block of foreign floor, or the whole box is drawn as a black rectangle.
 *   1. a backdrop (the picture's border mostly opaque) is taken away from the border inwards, by its own colour;
 *   2. soft see-through pixels (a shadow) stay only right at the piece's edge (anti-aliasing), never as an area;
 *   3. nothing outside where the sketch has the piece (`expect`, 0–1 of the picture, from referenceBox), with a
 *      small margin for the AI's drift;
 *   4. only the piece itself: specks and parts not joined to it are dropped.
 * Returns a new picture; null when nothing of the piece is left (it can't be used).
 */
export function cleanPiece(piece: Rgba, expect?: { x0: number; y0: number; x1: number; y1: number } | null): Rgba | null {
  const { width: w, height: h } = piece;
  const d = new Uint8ClampedArray(piece.data);
  const A = (p: number) => d[p * 4 + 3];
  // 1. a backdrop: grown from the opaque border through small colour steps, staying near the border's colours
  let border = 0, opaqueBorder = 0;
  const edge: number[] = [];
  for (let x = 0; x < w; x++) edge.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y++) edge.push(y * w, y * w + w - 1);
  for (const p of edge) { border++; if (A(p) >= 128) opaqueBorder++; }
  if (opaqueBorder > border * 0.5) {
    const seen = new Uint8Array(w * h), stack: number[] = [];
    const near = (p: number, q: number, t: number) => Math.max(Math.abs(d[p * 4] - d[q * 4]), Math.abs(d[p * 4 + 1] - d[q * 4 + 1]), Math.abs(d[p * 4 + 2] - d[q * 4 + 2])) <= t;
    const seedOf = new Int32Array(w * h).fill(-1);
    for (const p of edge) if (A(p) >= 128 && !seen[p]) { seen[p] = 1; seedOf[p] = p; stack.push(p); }
    while (stack.length) {
      const p = stack.pop()!, x = p % w, y = (p - x) / w;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) {
        if (q < 0 || seen[q] || A(q) < 128 || !near(p, q, 12) || !near(seedOf[p], q, 40)) continue;
        seen[q] = 1; seedOf[q] = seedOf[p]; stack.push(q);
      }
    }
    for (let p = 0; p < w * h; p++) if (seen[p]) d[p * 4 + 3] = 0;
  }
  // 2. soft pixels only within 2 px of the solid piece
  const solid = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) if (A(p) >= 200) solid[p] = 1;
  const R = 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x;
    if (solid[p] || !A(p)) continue;
    let by = false;
    for (let dy = -R; dy <= R && !by; dy++) for (let dx = -R; dx <= R; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < w && yy < h && solid[yy * w + xx]) { by = true; break; }
    }
    if (!by) d[p * 4 + 3] = 0;
  }
  // 3. only where the sketch has the piece (a margin of 4% of its size, at least 4 px, half that below it, for the AI's drift)
  if (expect && expect.x1 > expect.x0 && expect.y1 > expect.y0) {
    const mx = Math.max(4, 0.04 * (expect.x1 - expect.x0) * w), my = Math.max(4, 0.04 * (expect.y1 - expect.y0) * h);
    // less below it: the floor round the feet is what the AI most often leaves, and a piece never sinks into it
    const x0 = expect.x0 * w - mx, x1 = expect.x1 * w + mx, y0 = expect.y0 * h - my, y1 = expect.y1 * h + Math.max(2, my / 2);
    // only when most of what the AI drew is there: a piece drawn well off its sketch is kept whole, not cut
    let inside = 0, all = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] >= 128) { all++; if (x >= x0 && x < x1 && y >= y0 && y < y1) inside++; }
    if (all && inside >= all * 0.6) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x < x0 || x >= x1 || y < y0 || y >= y1) d[(y * w + x) * 4 + 3] = 0;
  }
  // 4. the piece's own parts: the largest one, and any other at least 2% of it (a chair's separate leg tips)
  const label = new Int32Array(w * h).fill(-1), sizes: number[] = [];
  for (let p0 = 0; p0 < w * h; p0++) {
    if (A(p0) < 128 || label[p0] >= 0) continue;
    const id = sizes.length, stack = [p0];
    label[p0] = id;
    let n = 0;
    while (stack.length) {
      const p = stack.pop()!, x = p % w, y = (p - x) / w;
      n++;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy, q = yy * w + xx;
        if ((dx || dy) && xx >= 0 && yy >= 0 && xx < w && yy < h && label[q] < 0 && A(q) >= 128) { label[q] = id; stack.push(q); }
      }
    }
    sizes.push(n);
  }
  if (!sizes.length) return null;
  const big = Math.max(...sizes);
  for (let p = 0; p < w * h; p++) if (label[p] >= 0 && sizes[label[p]] < big * 0.02) d[p * 4 + 3] = 0;
  return { data: d, width: w, height: h };
}

/**
 * A piece's 3D box (% of the picture, as renderGuide gives it) in pixels, exactly: the box a library piece is
 * stretched to. (`pxBox` always adds at least 6 px round it, for cutting room; a placed piece must not grow.)
 */
export function exactBox(b: [number, number, number, number], W: number, H: number): PxBox {
  return {
    x0: Math.max(0, Math.round((b[0] / 100) * W)), y0: Math.max(0, Math.round((b[1] / 100) * H)),
    x1: Math.min(W, Math.round(((b[0] + b[2]) / 100) * W)), y1: Math.min(H, Math.round(((b[1] + b[3]) / 100) * H)),
  };
}

/** A 0–1 profile resampled to n bins (each bin the mean of what it covers). */
function resample(p: ArrayLike<number>, n: number): Float32Array {
  const out = new Float32Array(n), m = p.length;
  for (let k = 0; k < n; k++) {
    const a = (k * m) / n, b = ((k + 1) * m) / n;
    let s = 0, w = 0;
    for (let j = Math.floor(a); j < Math.ceil(b) && j < m; j++) { const c = Math.min(b, j + 1) - Math.max(a, j); s += p[j] * c; w += c; }
    out[k] = w ? s / w : 0;
  }
  return out;
}

/**
 * A monotone map from the target's axis to the source's (both 0–1) that lines up their fill profiles (how much of
 * each row or column the piece covers): a dynamic time warp kept close to the straight stretch, so a table's top
 * lands on the 3D room's top and its legs on its legs, while a profile with no clear match stays stretched evenly.
 */
/**
 * The warp made smooth and steady: a time warp's path runs flat (the same source row read for several target rows)
 * then jumps (rows skipped), which drew a piece in stair-steps, blocks of it repeated and shifted (a tub chair's back
 * in slabs). Smoothed over 3 bins, then kept rising at 0.4–2.5 times the even stretch's pace, its ends where they were.
 */
export function smoothWarp(g: number[], n: number): number[] {
  const R = 1, s = g.map((_, i) => { let t = 0, c = 0; for (let k = Math.max(0, i - R); k <= Math.min(n - 1, i + R); k++) { t += g[k]; c++; } return t / c; });
  const lo = 0.4 / n, hi = 2.5 / n;
  s[0] = g[0];
  for (let i = 1; i < n; i++) s[i] = Math.min(s[i - 1] + hi, Math.max(s[i - 1] + lo, s[i]));
  // pulled back so the last bin is where the warp had it, the steps kept within their bounds
  const end = g[n - 1];
  for (let i = n - 1; i > 0 && s[i] > end - (n - 1 - i) * lo; i--) s[i] = Math.max(s[i - 1] + lo, end - (n - 1 - i) * lo);
  return s;
}

export function alignProfiles(target: ArrayLike<number>, source: ArrayLike<number>, n = 160): (t: number) => number {
  const T = resample(target, n), S = resample(source, n);
  const LEAN = 0.6, STEP = 0.01; // cost per bin off the diagonal (as a share of the axis) and per non-diagonal step
  const D = new Float32Array(n * n), from = new Uint8Array(n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const c = Math.abs(T[i] - S[j]) + (LEAN * Math.abs(i - j)) / n;
    if (!i && !j) { D[0] = c; continue; }
    let best = Infinity, f = 0;
    if (i && j && D[(i - 1) * n + j - 1] < best) { best = D[(i - 1) * n + j - 1]; f = 0; }
    if (i && D[(i - 1) * n + j] + STEP < best) { best = D[(i - 1) * n + j] + STEP; f = 1; }
    if (j && D[i * n + j - 1] + STEP < best) { best = D[i * n + j - 1] + STEP; f = 2; }
    D[i * n + j] = c + best; from[i * n + j] = f;
  }
  // back along the path: each target bin reads the mean of the source bins matched to it
  const sum = new Float32Array(n), cnt = new Float32Array(n);
  for (let i = n - 1, j = n - 1; ; ) {
    sum[i] += j; cnt[i]++;
    if (!i && !j) break;
    const f = from[i * n + j];
    if (f === 0) { i--; j--; } else if (f === 1) i--; else j--;
  }
  const g0 = Array.from(sum, (s, i) => (s / cnt[i] + 0.5) / n);
  const g = smoothWarp(g0, n);
  return (t: number) => {
    const f = t * n - 0.5;
    if (f <= 0) return Math.max(0, g[0] + f / n);
    if (f >= n - 1) return Math.min(1, g[n - 1] + (f - (n - 1)) / n);
    const k = Math.floor(f), w = f - k;
    return g[k] * (1 - w) + g[k + 1] * w;
  };
}

/**
 * How a ready-made piece's rows and columns line up with the piece's own shape in the 3D room (`shape`: its whole
 * outline at this camera, 1 where it is, W × H): the library piece is the type's sample at its typical size and the
 * library camera's angle, so stretched evenly to another size or angle its top comes out too thick or thin and its
 * legs off their place. Null when the shape has nothing in the target box.
 */
function fitToShape(piece: Rgba, src: PxBox, shape: ArrayLike<number>, target: PxBox, W: number, H: number, flip: boolean): { gx: (t: number) => number; gy: (t: number) => number } | null {
  const tx0 = Math.max(0, target.x0), ty0 = Math.max(0, target.y0), tx1 = Math.min(W, target.x1), ty1 = Math.min(H, target.y1);
  const tw = tx1 - tx0, th = ty1 - ty0;
  if (tw < 4 || th < 4) return null;
  const rowT = new Float32Array(th), colT = new Float32Array(tw);
  let on = 0;
  for (let y = ty0; y < ty1; y++) for (let x = tx0; x < tx1; x++) if (shape[y * W + x]) { rowT[y - ty0]++; colT[flip ? tx1 - 1 - x : x - tx0]++; on++; }
  if (on < 16) return null;
  for (let k = 0; k < th; k++) rowT[k] /= tw;
  for (let k = 0; k < tw; k++) colT[k] /= th;
  const sw = src.x1 - src.x0, sh = src.y1 - src.y0;
  const rowS = new Float32Array(sh), colS = new Float32Array(sw);
  for (let y = src.y0; y < src.y1; y++) for (let x = src.x0; x < src.x1; x++) if (piece.data[(y * piece.width + x) * 4 + 3] >= 128) { rowS[y - src.y0]++; colS[x - src.x0]++; }
  for (let k = 0; k < sh; k++) rowS[k] /= sw;
  for (let k = 0; k < sw; k++) colS[k] /= sh;
  return { gx: alignProfiles(colT, colS), gy: alignProfiles(rowT, rowS) };
}

/** How far (share of the box) the shape fit may move a row or column off the even stretch. */
const MAX_SHIFT = 0.12;

/**
 * The piece (a transparent picture) drawn into `target` on a W × H canvas: its opaque box stretched to the target
 * box (the piece's 3D box seen by the same camera: only its size changes). Bilinear, so edges stay smooth; a pixel
 * is the piece from half alpha on. Returns the piece on black and where it is (0–1).
 */
/**
 * How much a piece's photo may be stretched off its own proportions (per axis) to fill its place in the 3D room.
 * The photo's proportions are kept (bottom-centred) only for the rest of a larger mismatch: a little stretch can't
 * be seen, while a piece much smaller than its 3D place leaves the place empty and its shadow, hotspot and the
 * pieces it hides no longer line up with it.
 */
export const MAX_STRETCH = 0.25;
/**
 * Box-like pieces (bookcase, sideboard, TV unit, wardrobe, dining table, desk) fill their planned place: stretching a
 * plain box barely shows, while kept in proportion such a piece can leave half its place empty (a typical-size sample
 * in a longer or taller plan). Sofas, chairs, beds, lamps and plants keep their photo's proportions.
 */
export const FILLS_PLACE: ReadonlySet<string> = new Set(["shelf", "console", "media", "wardrobe", "dining", "desk"]);

/** Fit keeping the photo's proportions within MAX_STRETCH, bottom-centred for floor contact. */
export function proportionateBox(src: PxBox, target: PxBox, maxStretch = MAX_STRETCH): PxBox {
  const sw = src.x1 - src.x0, sh = src.y1 - src.y0;
  const tw = target.x1 - target.x0, th = target.y1 - target.y0;
  if (sw <= 0 || sh <= 0 || tw <= 0 || th <= 0) return target;
  const k = Math.min(tw / sw, th / sh);
  const kx = Math.min(tw / sw, k * (1 + maxStretch)), ky = Math.min(th / sh, k * (1 + maxStretch));
  const w = Math.max(1, Math.round(sw * kx)), h = Math.max(1, Math.round(sh * ky));
  const x0 = target.x0 + Math.floor((tw - w) / 2);
  return { x0, x1: x0 + w, y0: target.y1 - h, y1: target.y1 };
}

export function placePiece(piece: Rgba, target: PxBox, W: number, H: number, flip = false, shape?: ArrayLike<number>, preserveProportions = true): { colour: Rgba; alpha: Float32Array } {
  const colour: Rgba = { data: new Uint8ClampedArray(W * H * 4), width: W, height: H };
  const alpha = new Float32Array(W * H);
  for (let i = 3; i < colour.data.length; i += 4) colour.data[i] = 255;
  const src = coreBox(piece);
  if (!src) return { colour, alpha };
  const place = target;
  if (preserveProportions) target = proportionateBox(src, target);
  // the shape fit reads the 3D outline inside the piece's whole place: only when the piece fills it
  const fills = target.x0 === place.x0 && target.x1 === place.x1 && target.y0 === place.y0 && target.y1 === place.y1;
  const tw = Math.max(1, target.x1 - target.x0), th = Math.max(1, target.y1 - target.y0);
  const d = piece.data, pw = piece.width;
  const at = (x: number, y: number, c: number) => d[(Math.min(piece.height - 1, Math.max(0, y)) * pw + Math.min(pw - 1, Math.max(0, x))) * 4 + c];
  // where each target row / column reads the piece from (0–1 of its opaque box): straight across, or matched to the
  // piece's shape in the 3D room (its top, legs, seat where the 3D room has them)
  let gx = (t: number) => t, gy = (t: number) => t;
  if (shape && fills) {
    const fit = fitToShape(piece, src, shape, target, W, H, flip);
    // never far from the even stretch: a real piece differs from its sketch, and a fit that wanders smears rows
    // and columns (a seat stretched into the legs). Up to 12% of the box is enough to put a top or legs in place
    if (fit) { gx = (t) => Math.min(t + MAX_SHIFT, Math.max(t - MAX_SHIFT, fit.gx(t))); gy = (t) => Math.min(t + MAX_SHIFT, Math.max(t - MAX_SHIFT, fit.gy(t))); }
  }
  for (let y = Math.max(0, target.y0); y < Math.min(H, target.y1); y++) for (let x = Math.max(0, target.x0); x < Math.min(W, target.x1); x++) {
    const tx = (flip ? target.x1 - 1 - x + 0.5 : x - target.x0 + 0.5) / tw, ty = (y - target.y0 + 0.5) / th;
    const u = gx(tx) * (src.x1 - src.x0) + src.x0 - 0.5, v = gy(ty) * (src.y1 - src.y0) + src.y0 - 0.5;
    const ux = Math.floor(u), vy = Math.floor(v), fx = u - ux, fy = v - vy;
    const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
    const a00 = at(ux, vy, 3), a10 = at(ux + 1, vy, 3), a01 = at(ux, vy + 1, 3), a11 = at(ux + 1, vy + 1, 3);
    const aw = a00 * w00 + a10 * w10 + a01 * w01 + a11 * w11;
    if (aw / 255 < 0.5) continue;
    const p = y * W + x, i = p * 4;
    // colour un-premultiplied over the edge (each neighbour weighed by its own opacity), so the transparent
    // background's colour (black, or a shadow pool's) never darkens or lightens the rim
    for (let c = 0; c < 3; c++) colour.data[i + c] = (at(ux, vy, c) * a00 * w00 + at(ux + 1, vy, c) * a10 * w10 + at(ux, vy + 1, c) * a01 * w01 + at(ux + 1, vy + 1, c) * a11 * w11) / aw;
    alpha[p] = 1;
  }
  return shape && fills ? fitRowsToShape({ colour, alpha }, shape, target, W, H) : { colour, alpha };
}

/** How far a row's span may differ from the 3D outline's (ratio) and still be moved onto it. */
const ROW_FIT = 0.45;
/**
 * Each row of a placed piece moved onto the 3D outline's own row (its outer ends, left and right): the columns line
 * up for the piece as a whole only, so a part narrower or wider in the sample than in the plan (a round table's foot,
 * a top's overhang) stayed off its place. A row whose span differs from the outline's by more than ROW_FIT (a leg
 * the sample lacks or has elsewhere) is left as it is, so nothing is ever smeared across a gap.
 */
export function fitRowsToShape(placed: { colour: Rgba; alpha: Float32Array }, shape: ArrayLike<number>, target: PxBox, W: number, H: number): { colour: Rgba; alpha: Float32Array } {
  const rows = fitLines(placed, shape, target, W, H, true);
  return fitLines(rows, shape, target, W, H, false);
}

/** fitRowsToShape along one axis: every row (`rows`) or every column moved onto the outline's own ends. */
function fitLines(placed: { colour: Rgba; alpha: Float32Array }, shape: ArrayLike<number>, target: PxBox, W: number, H: number, rows: boolean): { colour: Rgba; alpha: Float32Array } {
  const { colour, alpha } = placed;
  const x0 = Math.max(0, target.x0), x1 = Math.min(W, target.x1), y0 = Math.max(0, target.y0), y1 = Math.min(H, target.y1);
  const [l0, l1, s0, s1] = rows ? [y0, y1, x0, x1] : [x0, x1, y0, y1];
  const at = (line: number, k: number) => (rows ? line * W + k : k * W + line);
  const outC = new Uint8ClampedArray(colour.data), outA = new Float32Array(alpha);
  for (let line = l0; line < l1; line++) {
    let a = -1, b = -1, c = -1, d = -1;
    for (let k = s0; k < s1; k++) { const p = at(line, k); if (alpha[p] >= 0.5) { if (a < 0) a = k; b = k; } if (shape[p]) { if (c < 0) c = k; d = k; } }
    if (a < 0 || c < 0 || (a === c && b === d)) continue;
    const sw = b - a + 1, tw = d - c + 1;
    if (sw < 3 || tw < 3 || Math.abs(tw / sw - 1) > ROW_FIT) continue;
    for (let k = s0; k < s1; k++) { const p = at(line, k); outA[p] = 0; outC[p * 4] = outC[p * 4 + 1] = outC[p * 4 + 2] = 0; }
    for (let k = c; k <= d; k++) {
      const sk = Math.min(b, Math.max(a, Math.round(a + ((k - c + 0.5) * sw) / tw - 0.5))), q = at(line, sk), p = at(line, k);
      if (alpha[q] < 0.5) continue;
      outA[p] = 1;
      for (let j = 0; j < 3; j++) outC[p * 4 + j] = colour.data[q * 4 + j];
    }
  }
  return { colour: { data: outC, width: W, height: H }, alpha: outA };
}

/**
 * The piece's upholstery in a new colour, keeping its light and texture: the library pieces are photographed in
 * neutral light grey, so the near-grey pixels are the fabric (wood, metal and dark legs keep their own colour).
 */
export function recolour(colour: Rgba, alpha: Float32Array, hex: string, upholsteryMask?: ArrayLike<number>): Rgba {
  if (upholsteryMask && upholsteryMask.length !== alpha.length) throw new Error("Upholstery mask dimensions do not match layer");
  const { width: W, height: H } = colour;
  const fabric = new Float32Array(alpha.length), d = colour.data;
  for (let p = 0; p < alpha.length; p++) {
    if (alpha[p] < 0.5) continue;
    const i = p * 4, r = d[i], g = d[i + 1], b = d[i + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (upholsteryMask ? upholsteryMask[p] >= 0.5 : mx > 70 && (mx - mn) / mx < 0.16) fabric[p] = 1;
  }
  // the fabric in the new colour, keeping its light and its weave: the AI's grey pieces are evenly lit and low in
  // contrast, and dyed as they were they came out flat, one plastic colour. The shading (the fabric's light, blurred
  // over the weave) is spread a little (1.5×) and the weave (what the blur leaves out) laid back on top
  const L = new Float32Array(alpha.length);
  const ls: number[] = [];
  for (let p = 0; p < alpha.length; p++) if (fabric[p]) { const i = p * 4; L[p] = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114; if (p % 3 === 0) ls.push(L[p]); }
  ls.sort((a, b) => a - b);
  const ref = Math.max(1, ls.length ? ls[ls.length >> 1] : 128);
  const r6 = Math.max(2, Math.round(Math.min(W, H) * 0.004));
  const num = blur(L.map((v, p) => (fabric[p] ? v : 0)), W, H, r6), den = blur(fabric, W, H, r6);
  const hn = parseInt(hex.replace("#", "").slice(0, 6), 16), tint = [(hn >> 16) & 255, (hn >> 8) & 255, hn & 255];
  const tl = Math.max(20, tint[0] * 0.299 + tint[1] * 0.587 + tint[2] * 0.114);
  const out: Rgba = { data: new Uint8ClampedArray(d), width: W, height: H };
  for (let p = 0; p < alpha.length; p++) {
    const i = p * 4;
    if (alpha[p] < 0.5) { out.data[i] = out.data[i + 1] = out.data[i + 2] = 0; out.data[i + 3] = 255; continue; }
    if (!fabric[p]) continue;
    const mean = den[p] > 0.01 ? num[p] / den[p] : L[p];
    const shade = Math.max(0.35, Math.min(1.45, 1 + (mean / ref - 1) * 1.5)), weave = (L[p] - mean) * (0.6 + tl / 255);
    for (let c = 0; c < 3; c++) out.data[i + c] = tint[c] * shade + weave * (tint[c] / tl);
  }
  return out;
}

/** Whether a piece's fabric takes the person's colours: upholstered pieces and rugs. Wood, stone and metal pieces
 *  (tables, sideboards, shelves, lamps) keep their own materials: a grey stone top is not fabric. */
export const RECOLOURED = new Set(["sofa", "chair", "bed", "bench", "dchair", "rug"]);

/**
 * Step 6 of the layer algorithm (every piece lit by the room's one light): a ready-made piece comes lit by the
 * library's studio light (`from`); each of its pixels is shaded as the room's main light (`to`) shades a surface
 * facing that way, instead. `normals`: the 3D room's surface direction at each pixel (x right, y up, z towards the
 * camera; three numbers a pixel, as renderGuide's normal pass gives them), the piece lined up with its 3D outline so
 * they are its own. The ratio of the two shadings (soft daylight: a share `ambient` reaches every surface) is kept
 * within 0.7–1.4: a piece is never relit into black or white. Pixels with no normal keep their colour.
 */
export function relightBySurface(colour: Rgba, alpha: Float32Array, normals: ArrayLike<number>, from: readonly [number, number, number], to: readonly [number, number, number], ambient = 0.6, tint?: readonly [number, number, number]): Rgba {
  if (normals.length !== alpha.length * 3) return colour;
  const out: Rgba = { data: new Uint8ClampedArray(colour.data), width: colour.width, height: colour.height };
  const dot = (l: readonly number[], x: number, y: number, z: number) => Math.max(0, x * l[0] + y * l[1] + z * l[2]);
  // the room's light colour (`tint`, a configured sun: warm when low), as much as the light falls on the surface
  const t = tint ?? [1, 1, 1];
  for (let p = 0; p < alpha.length; p++) {
    if (alpha[p] < 0.5) continue;
    const x = normals[p * 3], y = normals[p * 3 + 1], z = normals[p * 3 + 2], n = Math.hypot(x, y, z);
    if (n < 0.5) continue;
    const studio = ambient + (1 - ambient) * dot(from, x / n, y / n, z / n), direct = (1 - ambient) * dot(to, x / n, y / n, z / n);
    for (let c = 0; c < 3; c++) out.data[p * 4 + c] = colour.data[p * 4 + c] * Math.min(1.4, Math.max(0.7, (ambient + direct * t[c]) / studio));
  }
  return out;
}

/** A piece brightened or shaded as a whole to the light where it stands (the 3D room's light there). */
export type DirectionalLight = { normals: Float32Array; direction: [number, number, number]; strength: number; response?: Float32Array };
/** Normals are signed XYZ triples in image-aligned camera coordinates; direction points toward light. */
export function relit(colour: Rgba, alpha: Float32Array, k: number, light?: DirectionalLight): Rgba {
  if (light && (light.normals.length !== alpha.length * 3 || (light.response && light.response.length !== alpha.length))) throw new Error("Lighting map dimensions do not match layer");
  if (Math.abs(k - 1) < 0.01 && !light) return colour;
  const out: Rgba = { data: new Uint8ClampedArray(colour.data), width: colour.width, height: colour.height };
  const length = light ? Math.hypot(...light.direction) : 0;
  for (let p = 0; p < alpha.length; p++) if (alpha[p] >= 0.5) {
    let gain = k;
    if (light && length > 0) {
      const j = p * 3, n = light.normals;
      const nl = Math.hypot(n[j], n[j + 1], n[j + 2]);
      if (nl > 0) {
        const dot = (n[j] * light.direction[0] + n[j + 1] * light.direction[1] + n[j + 2] * light.direction[2]) / (nl * length);
        const response = Math.max(0, Math.min(1, light.response?.[p] ?? 1));
        gain *= 1 + Math.max(0, Math.min(0.6, light.strength)) * response * (Math.max(0, dot) - 0.5);
      }
    }
    for (let c = 0; c < 3; c++) out.data[p * 4 + c] = colour.data[p * 4 + c] * gain;
  }
  return out;
}

/** A shadow image with the 3D room's own shadow of the piece laid in (multiplied): `cast` 255 = none. */
export function withRoomShadow(shadow: Rgba, cast: Uint8Array | undefined, own?: ArrayLike<number>): Rgba {
  if (!cast) return shadow;
  const { width: W, height: H } = shadow;
  const out: Rgba = { data: new Uint8ClampedArray(shadow.data), width: W, height: H };
  // inside the 3D piece's own outline (`own`) the 3D render has the piece itself, not the room's shade. A real piece
  // seldom fills that outline exactly (a photo's own shape, its proportions kept): where the room shows through
  // there, the shade round the outline is carried in (each ring from the one outside it), a little lighter, so no
  // pale ghost of the 3D shape stands round the piece, and no dark one either
  const v = own ? fillInward(cast, own, W, H) : cast;
  for (let p = 0; p < v.length; p++) { const i = p * 4, x = combineShade(out.data[i], v[p]); out.data[i] = out.data[i + 1] = out.data[i + 2] = x; }
  return out;
}

/** The darkest a floor or wall gets from shadows together (the piece itself stays black: its own pixels are 0). */
export const SHADOW_FLOOR = 0.22;
/**
 * Two shadow values (255 = none) together, as a photograph shows them: the darker one, and only a share (35%) of the
 * other on top, never darker than SHADOW_FLOOR. Multiplied, five shadow terms (contact line, pool, the key light's
 * shadow, occlusion, the sun's) took the floor under a table to near black, a slab rather than a shadow.
 */
export function combineShade(a: number, b: number): number {
  if (a === 0) return 0;
  const da = 1 - a / 255, db = 1 - b / 255;
  const d = Math.min(1 - SHADOW_FLOOR, Math.max(da, db) + 0.35 * Math.min(da, db));
  return Math.round(255 * (1 - Math.max(0, d)));
}

/** `cast` with the pixels inside `own` filled from outside it, ring by ring (mean of the known 8 neighbours), 15% lighter. */
export function fillInward(cast: Uint8Array, own: ArrayLike<number>, W: number, H: number): Uint8Array {
  const v = Float32Array.from(cast), known = new Uint8Array(cast.length);
  // the outline widened by 2 px: the 3D render's own edge pixels (anti-aliased, the piece's) aren't the room's shade
  const hole = new Uint8Array(cast.length);
  // widened by 6 px: right round the 3D shape the shade is its darkest (contact, occlusion); carried in from there it
  // drew a dark ghost of the 3D shape (a dark oval behind a two-drum coffee table)
  const G = 6;
  for (let p = 0; p < cast.length; p++) if (own[p]) { const x = p % W, y = (p - x) / W; for (let dy = -G; dy <= G; dy++) for (let dx = -G; dx <= G; dx++) { const u = x + dx, w = y + dy; if (u >= 0 && w >= 0 && u < W && w < H) hole[w * W + u] = 1; } }
  let todo: number[] = [];
  for (let p = 0; p < cast.length; p++) { if (hole[p]) todo.push(p); else known[p] = 1; }
  while (todo.length) {
    const next: number[] = [], set: [number, number][] = [];
    for (const p of todo) {
      const x = p % W, y = (p - x) / W;
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const u = x + dx, w = y + dy;
        if ((dx || dy) && u >= 0 && w >= 0 && u < W && w < H && known[w * W + u]) { s += v[w * W + u]; n++; }
      }
      if (n) set.push([p, s / n]); else next.push(p);
    }
    if (!set.length) { for (const p of next) v[p] = 255; break; }
    for (const [p, val] of set) { v[p] = val; known[p] = 1; }
    todo = next;
  }
  const out = new Uint8Array(cast.length);
  for (let p = 0; p < cast.length; p++) out[p] = own[p] ? Math.round(255 - (255 - v[p]) * 0.85) : hole[p] ? Math.round((v[p] + cast[p]) / 2) : cast[p];
  return out;
}

/**
 * The photo finish's gentle S-curve (0–1 → 0–1): a little more contrast in the mid-tones, never crushing the darks.
 * x − a·sin(2πx)/2π keeps 0 and 1, is monotone, and its slope is 1 − a in the shadows and highlights and 1 + a in the
 * middle: dark wood, a black floor or the gaps between sofa cushions keep their detail (88% of their value). The
 * curve before 10 Dec 2026 halved everything near black (slope 0.5 there), so dark floors and dark fabric came out
 * flat black.
 */
export function toneCurve(x: number): number {
  const a = 0.12;
  return Math.min(1, Math.max(0, x - (a * Math.sin(2 * Math.PI * x)) / (2 * Math.PI)));
}

/**
 * The look of a photograph, per pixel and by position, so it gives the same result on the background and on every
 * layer drawn over it: a gentle S-curve, a touch warmer white balance, a soft vignette and fine grain.
 */
export function photoFinish(img: Rgba, onlyWhere?: Float32Array): Rgba {
  const { width: W, height: H } = img;
  const out: Rgba = { data: new Uint8ClampedArray(img.data), width: W, height: H };
  const curve = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) curve[v] = Math.round(255 * toneCurve(v / 255));
  const cx = W / 2, cy = H / 2, rr = Math.hypot(cx, cy);
  for (let p = 0; p < W * H; p++) {
    if (onlyWhere && onlyWhere[p] < 0.5) continue;
    const i = p * 4, x = p % W, y = (p - x) / W;
    const v = 1 - 0.14 * Math.pow(Math.hypot(x - cx, y - cy) / rr, 2.2);
    const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453, grain = (n - Math.floor(n) - 0.5) * 5;
    const wb = [1.02, 1, 0.965];
    for (let c = 0; c < 3; c++) out.data[i + c] = curve[Math.min(255, Math.max(0, Math.round(img.data[i + c] * wb[c] * v + grain)))];
  }
  return out;
}

/** Distance (px, 3-4 chamfer) from every pixel to the nearest pixel where `on` is `want`. */
function chamfer(on: ArrayLike<number>, W: number, H: number, want: boolean): Float32Array {
  const d = new Float32Array(W * H);
  for (let p = 0; p < d.length; p++) d[p] = !!on[p] === want ? 0 : 1e9;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? 1e9 : d[y * W + x]);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = y * W + x; d[p] = Math.min(d[p], at(x - 1, y) + 3, at(x, y - 1) + 3, at(x - 1, y - 1) + 4, at(x + 1, y - 1) + 4); }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const p = y * W + x; d[p] = Math.min(d[p], at(x + 1, y) + 3, at(x, y + 1) + 3, at(x + 1, y + 1) + 4, at(x - 1, y + 1) + 4); }
  for (let p = 0; p < d.length; p++) d[p] /= 3;
  return d;
}

/**
 * The AI's piece cut out against the sketch it was made from (`sketch`: its silhouette, any size, 1 = piece, in the
 * same square framing as the picture). The AI is asked for the piece alone on a transparent background, but often
 * leaves an opaque studio floor, a haze or a shadow pool round it; cleanPiece removes a backdrop only when it reaches
 * the picture's border, and otherwise only trims to a box, so on a wall it showed as a grey box round the piece.
 *   · far outside the silhouette (more than 6% of the piece's size): never the piece;
 *   · the background's colour is learnt from what the AI left there;
 *   · in a band round the silhouette's edge (2% in, 6% out) a pixel close to that colour is background, fading out
 *     between 18 and 40 levels apart (a soft, true edge); a transparent background leaves the band as the AI drew it.
 */
export function matteToSketch(piece: Rgba, sketch: { mask: ArrayLike<number>; width: number; height: number }): Rgba {
  const { width: w, height: h } = piece;
  const out: Rgba = { data: new Uint8ClampedArray(piece.data), width: w, height: h };
  const d = out.data, s = new Uint8Array(w * h);
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!sketch.mask[Math.min(sketch.height - 1, Math.floor((y / h) * sketch.height)) * sketch.width + Math.min(sketch.width - 1, Math.floor((x / w) * sketch.width))]) continue;
    s[y * w + x] = 1; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  if (x1 <= x0 || y1 <= y0) return out;
  const size = Math.max(x1 - x0, y1 - y0), inner = Math.max(1, size * 0.02), outer = Math.max(3, size * 0.06);
  const dOut = chamfer(s, w, h, true), dIn = chamfer(s, w, h, false);
  // what the AI left far outside: the background's colour (median), if it left enough to tell
  const rs: number[] = [], gs: number[] = [], bs: number[] = [];
  for (let p = 0; p < w * h; p++) if (d[p * 4 + 3] >= 128 && dOut[p] > outer) { rs.push(d[p * 4]); gs.push(d[p * 4 + 1]); bs.push(d[p * 4 + 2]); }
  const med = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1];
  const bg = rs.length > 50 ? [med(rs), med(gs), med(bs)] : null;
  // only when the picture lines up with its sketch (most of the picture's piece inside the silhouette widened): a
  // library picture made from an older sketch, or a product's own shape, isn't cut by today's sketch (it had parts of
  // a sofa removed and showed it half see-through)
  let opaque = 0, inside = 0;
  for (let p = 0; p < w * h; p++) if (d[p * 4 + 3] >= 128 && (!bg || Math.max(Math.abs(d[p * 4] - bg[0]), Math.abs(d[p * 4 + 1] - bg[1]), Math.abs(d[p * 4 + 2] - bg[2])) >= 40)) { opaque++; if (dOut[p] <= outer) inside++; }
  if (!bg || !opaque || inside / opaque < 0.9) return out;
  // and only when that background differs from the piece itself (inside the silhouette): else what lies outside may
  // be more of the piece (a real sofa longer than its sketch), and can't be told apart
  const pr: number[] = [], pg: number[] = [], pb: number[] = [];
  for (let p = 0; p < w * h; p += 3) if (s[p] && d[p * 4 + 3] >= 128) { pr.push(d[p * 4]); pg.push(d[p * 4 + 1]); pb.push(d[p * 4 + 2]); }
  if (!pr.length || Math.max(Math.abs(med(pr) - bg[0]), Math.abs(med(pg) - bg[1]), Math.abs(med(pb) - bg[2])) < 25) return out;
  for (let p = 0; p < w * h; p++) {
    const i = p * 4;
    if (!d[i + 3]) continue;
    // never inside the silhouette (that is the piece, whatever its colour); outside it, only what looks like the
    // background (a studio floor, haze, a pool), near or far
    if (s[p]) continue;
    const band = dOut[p] <= outer;
    if (!band) { const dist = Math.max(Math.abs(d[i] - bg[0]), Math.abs(d[i + 1] - bg[1]), Math.abs(d[i + 2] - bg[2])); if (dist < 60) d[i + 3] = 0; continue; }
    const dist = Math.max(Math.abs(d[i] - bg[0]), Math.abs(d[i + 1] - bg[1]), Math.abs(d[i + 2] - bg[2]));
    if (dist < 18) d[i + 3] = 0;
    else if (dist < 40) d[i + 3] = Math.round(d[i + 3] * ((dist - 18) / 22));
  }
  return out;
}

/** A box blur of `m` (in place-safe), radius r, twice: close to a soft Gaussian. */
function blur(m: Float32Array, W: number, H: number, r: number): Float32Array {
  if (r < 1) return m;
  let a = m;
  for (let pass = 0; pass < 2; pass++) {
    const t = new Float32Array(a.length), o = new Float32Array(a.length);
    for (let y = 0; y < H; y++) { let s = 0; for (let x = -r; x < W + r; x++) { if (x + r < W && x + r >= 0) s += a[y * W + x + r]; if (x - r - 1 >= 0 && x - r - 1 < W) s -= a[y * W + x - r - 1]; if (x >= 0 && x < W) t[y * W + x] = s / (2 * r + 1); } }
    for (let x = 0; x < W; x++) { let s = 0; for (let y = -r; y < H + r; y++) { if (y + r < H && y + r >= 0) s += t[(y + r) * W + x]; if (y - r - 1 >= 0 && y - r - 1 < H) s -= t[(y - r - 1) * W + x]; if (y >= 0 && y < H) o[y * W + x] = s / (2 * r + 1); } }
    a = o;
  }
  return a;
}

/**
 * The piece's shadow image, drawn from its own outline (so it is always clean): black on the piece; on the floor a
 * dark contact line under everything that touches it and a soft pool round its foot; a flat piece (a rug) only a
 * faint edge; a piece on the wall (art, a mirror) a soft drop below it. White everywhere else (multiply).
 */
export function castShadow(alpha: Float32Array, W: number, H: number, kind: "standing" | "flat" | "hanging" = "standing"): Rgba {
  const amount = new Float32Array(W * H);
  let x0 = W, x1 = -1, y0 = H, y1 = -1;
  for (let p = 0; p < alpha.length; p++) if (alpha[p] >= 0.5) { const x = p % W, y = (p - x) / W; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const out: Rgba = { data: new Uint8ClampedArray(W * H * 4).fill(255), width: W, height: H };
  if (x1 < 0) return out;
  const pw = x1 - x0 + 1, ph = y1 - y0 + 1;
  if (kind === "hanging") {
    const drop = Math.max(2, Math.round(ph * 0.03));
    for (let p = 0; p < alpha.length; p++) if (alpha[p] >= 0.5 && p + drop * W < alpha.length) amount[p + drop * W] = 0.3;
    const soft = blur(amount, W, H, Math.max(2, Math.round(pw * 0.02)));
    amount.set(soft);
  } else if (kind === "flat") {
    for (let p = 0; p < alpha.length; p++) if (alpha[p] >= 0.5) amount[p] = 0.12;
    amount.set(blur(amount, W, H, Math.max(1, Math.round(pw * 0.006))));
  } else {
    // where the piece touches the floor: the lowest pixel of each column, and a little round it
    const band = Math.max(3, Math.round(ph * 0.035));
    for (let x = x0; x <= x1; x++) {
      let low = -1;
      for (let y = y1; y >= y0; y--) if (alpha[y * W + x] >= 0.5) { low = y; break; }
      if (low < 0 || low < y1 - ph * 0.12) continue; // only parts near the floor (not an arm's underside)
      // a little wider than the foot itself (a thin leg still leaves a mark), darkest right under it
      for (let xx = Math.max(0, x - band); xx <= Math.min(W - 1, x + band); xx++) for (let y = low - band; y <= low + band; y++) {
        if (y < 0 || y >= H) continue;
        const k = 0.8 * (1 - Math.abs(y - low) / (band + 1)) * (1 - Math.abs(xx - x) / (band + 1));
        if (k > amount[y * W + xx]) amount[y * W + xx] = k;
      }
    }
    const contact = blur(amount, W, H, Math.max(2, Math.round(pw * 0.012)));
    // a soft pool under the whole piece
    const cx = (x0 + x1) / 2, cy = y1 - ph * 0.02, rx = pw * 0.56, ry = Math.max(4, pw * 0.07);
    for (let y = Math.max(0, Math.floor(cy - ry * 2)); y < Math.min(H, Math.ceil(cy + ry * 2)); y++) for (let x = Math.max(0, Math.floor(cx - rx * 1.4)); x < Math.min(W, Math.ceil(cx + rx * 1.4)); x++) {
      const e = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
      const pool = 0.32 * Math.exp(-e * 1.6);
      const p = y * W + x;
      contact[p] = 1 - (1 - contact[p]) * (1 - pool);
    }
    amount.set(contact);
  }
  for (let p = 0; p < amount.length; p++) {
    const i = p * 4, v = alpha[p] >= 0.5 ? 0 : Math.round(255 * (1 - Math.min(0.85, amount[p])));
    out.data[i] = out.data[i + 1] = out.data[i + 2] = v;
  }
  return out;
}

/**
 * A placed library piece kept off the pieces in front of it. The 3D room's id render (`ids`: which item each pixel
 * shows, front-most) says where another standing piece hides this one: a desk's top in front of the seat of the chair
 * tucked under it, a table in front of the dining chairs behind it. One drawing order can't show both ways round
 * (the chair's back is in front of the desk), so the piece loses those pixels, and its shadow image stays white on
 * every other piece (a shadow is cast on the floor, never across a piece). Only inside `within` (the piece's own
 * whole 3D outline, Guide.alone): there another piece showing must stand in front of it. Outside it (an alternative
 * of another shape, a real product wider than its sketch) the piece shown is behind, and the drawing order decides.
 * `standing(id)`: ids that are pieces (not walls, floor or rugs).
 */
export function keepOffOthers(
  piece: { colour: Rgba; alpha: Float32Array; shadow: Rgba },
  ids: { data: ArrayLike<number>; keys: string[] },
  self: string,
  standing: (id: string) => boolean,
  within?: ArrayLike<number>,
  seeThrough?: ArrayLike<number>,
): { colour: Rgba; alpha: Float32Array; shadow: Rgba } {
  const alpha = new Float32Array(piece.alpha), colour: Rgba = { ...piece.colour, data: new Uint8ClampedArray(piece.colour.data) }, shadow: Rgba = { ...piece.shadow, data: new Uint8ClampedArray(piece.shadow.data) };
  const other = ids.keys.map((k) => k !== self && standing(k));
  for (let p = 0; p < alpha.length; p++) {
    const n = ids.data[p];
    if (!n || !other[n - 1]) continue;
    // the piece in front is glass there (`seeThrough`: the 3D room's material pass): this piece shows through it,
    // so it keeps its pixels (a glass coffee table no longer cuts a hole in the sofa behind it)
    if (seeThrough?.[p]) continue;
    const i = p * 4;
    const W = piece.colour.width, x = p % W;
    // just outside its own outline (1 px: where a stretched picture's edge rounds past the 3D outline) it is that
    // rounding, not more of the piece, so the piece there is dropped too
    const rim = !!within && !within[p] && ((x > 0 && within[p - 1]) || (x < W - 1 && within[p + 1]) || within[p - W] || within[p + W]);
    if (alpha[p] >= 0.5 && (!within || within[p] || rim)) { alpha[p] = 0; colour.data[i] = colour.data[i + 1] = colour.data[i + 2] = 0; }
    // its cast shadow never falls across another piece; but where the piece keeps its own pixels (outside its 3D
    // outline: a real piece taller or wider than its sketch) its shadow image stays black, or lighten would mix it
    // with whatever is drawn under it (the piece behind, the wall: a patchy, see-through piece)
    if (alpha[p] < 0.5) shadow.data[i] = shadow.data[i + 1] = shadow.data[i + 2] = 255;
  }
  return { colour, alpha, shadow };
}

/** How much light a glass part lets through (the room behind it, a little darker), and how much of the picture's own
 *  glass is kept as its reflection. */
export const GLASS_THROUGH = 0.82, GLASS_REFLECTION = 0.1;
/**
 * A piece's glass made see-through (`glass`: 1 where the 3D room has this piece's glass, Guide.materials). The library
 * picture's glass shows whatever the AI painted behind it (its studio floor, a grey board), which travelled with the
 * piece to every wall: a glass table top full of another floor. In the "pro-soft" format (room · shadow + colour) a
 * glass pixel lets the room and the pieces behind through, a little darker (GLASS_THROUGH), and brings only the
 * picture's reflections: a faint share of it (GLASS_REFLECTION) and its highlights (brighter than the glass's middle).
 * One pixel in from the piece's edge and from its other parts stays as drawn: the glass's rim and the frame. `alpha`
 * is unchanged (the glass is still the piece: hotspot, order). Fewer than 30 glass pixels: left as drawn.
 */
export function seeThroughGlass(piece: { colour: Rgba; alpha: Float32Array; shadow: Rgba }, glass: ArrayLike<number>): { colour: Rgba; alpha: Float32Array; shadow: Rgba } {
  const { width: W, height: H } = piece.colour, A = piece.alpha;
  const inner = new Uint8Array(W * H);
  let n = 0;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const p = y * W + x;
    if (A[p] < 0.5 || !glass[p]) continue;
    let all = true;
    for (let dy = -1; dy <= 1 && all; dy++) for (let dx = -1; dx <= 1; dx++) { const q = p + dy * W + dx; if (A[q] < 0.5 || !glass[q]) { all = false; break; } }
    if (all) { inner[p] = 1; n++; }
  }
  if (n < 30) return piece;
  const d = piece.colour.data, L = (p: number) => d[p * 4] * 0.299 + d[p * 4 + 1] * 0.587 + d[p * 4 + 2] * 0.114;
  const ls: number[] = [];
  for (let p = 0; p < W * H; p++) if (inner[p]) ls.push(L(p));
  ls.sort((a, b) => a - b);
  const mid = ls[ls.length >> 1];
  const colour: Rgba = { ...piece.colour, data: new Uint8ClampedArray(d) }, shadow: Rgba = { ...piece.shadow, data: new Uint8ClampedArray(piece.shadow.data) };
  for (let p = 0; p < W * H; p++) {
    if (!inner[p]) continue;
    const i = p * 4, hi = Math.max(0, Math.min(1, (L(p) - mid - 12) / Math.max(20, 255 - mid)));
    const k = GLASS_REFLECTION + 0.7 * hi;
    for (let c = 0; c < 3; c++) colour.data[i + c] = d[i + c] * k;
    shadow.data[i] = shadow.data[i + 1] = shadow.data[i + 2] = Math.round(255 * GLASS_THROUGH * (1 - k));
  }
  return { colour, alpha: piece.alpha, shadow };
}

/**
 * A placed piece with soft (anti-aliased) edges, for the "pro-soft" layer format: drawn as its shadow image
 * (multiply) and then its colour image ADDED ("lighter"), so a pixel the piece covers by `a` comes out
 * room · (1 − a) · its cast shadow + colour · a, exactly. The piece's 1-bit outline gets a coverage from a 3 × 3 box
 * round each pixel: one pixel in and one out of its edge are partly the piece. Only against the room: where the
 * pixel next to it shows another standing piece (`others`, e.g. keepOffOthers' cut along the piece in front, a
 * piece behind), the edge stays hard, or the room would show through a seam between two pieces. Inside the piece and
 * away from its edge nothing changes; `alpha` stays the 1-bit outline (what the piece is, for every other step).
 */
export function featherEdge(piece: { colour: Rgba; alpha: Float32Array; shadow: Rgba }, others?: (p: number) => boolean): { colour: Rgba; alpha: Float32Array; shadow: Rgba } {
  const { width: W, height: H } = piece.colour, A = piece.alpha;
  const colour: Rgba = { ...piece.colour, data: new Uint8ClampedArray(piece.colour.data) }, shadow: Rgba = { ...piece.shadow, data: new Uint8ClampedArray(piece.shadow.data) };
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && A[y * W + x] >= 0.5;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x, inside = A[p] >= 0.5;
    let n = 0, edge = false, blocked = false;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const q = on(x + dx, y + dy);
      if (q) n++;
      if (q !== inside) { edge = true; if (others && x + dx >= 0 && y + dy >= 0 && x + dx < W && y + dy < H && others((y + dy) * W + x + dx)) blocked = true; }
    }
    if (!edge || blocked || (!inside && others?.(p))) continue;
    const i = p * 4;
    // coverage: an inside pixel at the edge 0.5–1, an outside one 0–0.5 (n of 9 neighbours are the piece)
    const a = inside ? 0.5 + (0.5 * (n - 1)) / 8 : (0.5 * n) / 9;
    // the colour it brings: its own (inside), or the mean of the piece's pixels next to it (outside)
    let r = 0, g = 0, b = 0, k = 0, sh = 0, ks = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const j = (yy * W + xx) * 4;
      if (on(xx, yy)) { r += piece.colour.data[j]; g += piece.colour.data[j + 1]; b += piece.colour.data[j + 2]; k++; }
      else { sh += piece.shadow.data[j]; ks++; }
    }
    const c = inside ? [piece.colour.data[i], piece.colour.data[i + 1], piece.colour.data[i + 2]] : [r / k, g / k, b / k];
    for (let ch = 0; ch < 3; ch++) colour.data[i + ch] = c[ch] * a;
    // the room shows by 1 − a, in the cast shadow round the piece there
    const cast = inside ? (ks ? sh / ks : 255) : piece.shadow.data[i];
    shadow.data[i] = shadow.data[i + 1] = shadow.data[i + 2] = cast * (1 - a);
  }
  return { colour, alpha: piece.alpha, shadow };
}

/**
 * A placed piece's edge mended where its picture lost pixels: an AI piece's edge is rough (pixels nibbled out of a
 * straight edge), and the room showed through the notches, with the piece's own shadow, as a dark ragged rim. A
 * transparent pixel inside the piece's 3D outline (`own`) with at least 5 of its 8 neighbours the piece is a notch,
 * not the piece's shape: it takes the piece, in the mean colour of those neighbours. Two passes (2 px deep notches);
 * a straight edge never grows (a pixel beside it has at most 3 piece neighbours), and a gap the 3D outline has (between
 * legs, spindles) stays open. Before that, the rough edge's bumps and slivers just outside the 3D outline are dropped; and on the
 * outline's own edge a pixel with 3 piece neighbours is mended too (a thin leg or rail placed a pixel off its outline).
 */
export function mendNotches(placed: { colour: Rgba; alpha: Float32Array }, own: ArrayLike<number>, W: number, H: number, passes = 2): { colour: Rgba; alpha: Float32Array } {
  const alpha = Float32Array.from(placed.alpha), colour: Rgba = { ...placed.colour, data: new Uint8ClampedArray(placed.colour.data) };
  const d = colour.data;
  // the rough edge's bumps outside the 3D outline: what a 5×5 opening of the piece takes away (a speck, a bump up to
  // four pixels long on a straight edge, a sliver hugging the outline), within 2 px of the outline. A piece really
  // wider than its outline (a whole strip along a solid part, or a part five pixels across or more) keeps it, and so
  // does anything farther out
  const on = Uint8Array.from(alpha, (a) => (a >= 0.5 ? 1 : 0)), opened = new Uint8Array(W * H);
  const R = 2;
  for (let y = R; y < H - R; y++) for (let x = R; x < W - R; x++) {
    let all = 1;
    for (let dy = -R; dy <= R && all; dy++) for (let dx = -R; dx <= R; dx++) if (!on[(y + dy) * W + x + dx]) { all = 0; break; }
    if (all) for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) opened[(y + dy) * W + x + dx] = 1;
  }
  for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
    const p = y * W + x;
    if (!on[p] || own[p] || opened[p]) continue;
    let near = false;
    for (let dy = -2; dy <= 2 && !near; dy++) for (let dx = -2; dx <= 2; dx++) if (own[p + dy * W + dx]) { near = true; break; }
    if (near) alpha[p] = 0;
  }
  for (let k = 0; k < passes; k++) {
    const add: [number, number, number, number][] = [];
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const p = y * W + x;
      if (alpha[p] >= 0.5 || !own[p]) continue;
      let n = 0, r = 0, g = 0, b = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const q = p + dy * W + dx;
        if ((dx || dy) && alpha[q] >= 0.5) { n++; r += d[q * 4]; g += d[q * 4 + 1]; b += d[q * 4 + 2]; }
      }
      // on the outline's own edge, the piece beside it (a thin leg or rail placed a pixel off) is enough
      const rim = !own[p - 1] || !own[p + 1] || !own[p - W] || !own[p + W];
      if (n >= 5 || (k === 0 && rim && n >= 3)) add.push([p, r / n, g / n, b / n]);
    }
    if (!add.length) break;
    for (const [p, r, g, b] of add) { alpha[p] = 1; d[p * 4] = r; d[p * 4 + 1] = g; d[p * 4 + 2] = b; d[p * 4 + 3] = 255; }
  }
  bridgeThinGaps(alpha, d, own, W, H);
  return { colour, alpha };
}

/** How wide (px across) a part of the 3D outline may be to count as thin (a pole, leg, rail, stem). */
const THIN = 3;
/** The longest break (px along the part) bridged in a thin part. */
const THIN_GAP = 24;

/**
 * Breaks in a thin part closed (in place): the AI's rough edge nibbles a pole or leg one or two pixels wide all the
 * way through, so a floor lamp's stem or a chair's leg came out dashed, the room showing through the breaks. Along a
 * part of the 3D outline (`own`) at most THIN px across, a run of up to THIN_GAP transparent pixels with the piece
 * right at both ends (in the same column for an upright part, the same row for a level one) takes the piece, its
 * colour running from one end's to the other's. Only inside the 3D outline, so a gap the room's piece has (between
 * legs, spindles) never closes.
 */
export function bridgeThinGaps(alpha: Float32Array, d: Uint8ClampedArray, own: ArrayLike<number>, W: number, H: number): void {
  const across = (p: number, upright: boolean) => {
    // the outline's width through p, across the part (level for an upright part)
    const step = upright ? 1 : W, x = p % W, y = (p - x) / W;
    let n = 1;
    for (let k = 1; k <= THIN; k++) { const q = p - k * step; if ((upright ? x - k < 0 : y - k < 0) || !own[q]) break; n++; }
    for (let k = 1; k <= THIN; k++) { const q = p + k * step; if ((upright ? x + k >= W : y + k >= H) || !own[q]) break; n++; }
    return n;
  };
  const add: [number, number, number, number][] = [];
  for (const upright of [true, false]) {
    const lines = upright ? W : H, len = upright ? H : W;
    const at = (line: number, k: number) => (upright ? k * W + line : line * W + k);
    for (let line = 0; line < lines; line++) {
      let k = 1;
      while (k < len - 1) {
        const p = at(line, k);
        if (alpha[p] >= 0.5 || !own[p] || alpha[at(line, k - 1)] < 0.5) { k++; continue; }
        // a break starts at k, the piece just before it: find its other end
        let e = k;
        while (e < len && e - k < THIN_GAP && alpha[at(line, e)] < 0.5 && own[at(line, e)] && across(at(line, e), upright) <= THIN) e++;
        if (e < len && e > k && alpha[at(line, e)] >= 0.5) {
          const a = at(line, k - 1), b = at(line, e);
          for (let j = k; j < e; j++) {
            const t = (j - k + 1) / (e - k + 1);
            add.push([at(line, j), d[a * 4] * (1 - t) + d[b * 4] * t, d[a * 4 + 1] * (1 - t) + d[b * 4 + 1] * t, d[a * 4 + 2] * (1 - t) + d[b * 4 + 2] * t]);
          }
        }
        k = Math.max(k + 1, e);
      }
    }
  }
  for (const [p, r, g, b] of add) { alpha[p] = 1; d[p * 4] = r; d[p * 4 + 1] = g; d[p * 4 + 2] = b; d[p * 4 + 3] = 255; }
}
