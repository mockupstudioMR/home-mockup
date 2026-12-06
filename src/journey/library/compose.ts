/**
 * A library piece made into a wall's layer (Generator PRO's format: the piece on black, full picture size, and its
 * shadow image), sized and placed by the 3D room, recoloured to the person's moodboard. Pure functions on raw RGBA
 * pixels, so they run in the browser and in tests alike.
 */
import type { PxBox, Rgba } from "../wallScenes/layers";
import { dyeSurface } from "../wallScenes/wallPaint";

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
  const g = Array.from(sum, (s, i) => (s / cnt[i] + 0.5) / n);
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

/**
 * The piece (a transparent picture) drawn into `target` on a W × H canvas: its opaque box stretched to the target
 * box (the piece's 3D box seen by the same camera: only its size changes). Bilinear, so edges stay smooth; a pixel
 * is the piece from half alpha on. Returns the piece on black and where it is (0–1).
 */
export function placePiece(piece: Rgba, target: PxBox, W: number, H: number, flip = false, shape?: ArrayLike<number>): { colour: Rgba; alpha: Float32Array } {
  const colour: Rgba = { data: new Uint8ClampedArray(W * H * 4), width: W, height: H };
  const alpha = new Float32Array(W * H);
  for (let i = 3; i < colour.data.length; i += 4) colour.data[i] = 255;
  const src = opaqueBox(piece);
  if (!src) return { colour, alpha };
  const tw = Math.max(1, target.x1 - target.x0), th = Math.max(1, target.y1 - target.y0);
  const d = piece.data, pw = piece.width;
  const at = (x: number, y: number, c: number) => d[(Math.min(piece.height - 1, Math.max(0, y)) * pw + Math.min(pw - 1, Math.max(0, x))) * 4 + c];
  // where each target row / column reads the piece from (0–1 of its opaque box): straight across, or matched to the
  // piece's shape in the 3D room (its top, legs, seat where the 3D room has them)
  let gx = (t: number) => t, gy = (t: number) => t;
  if (shape) {
    const fit = fitToShape(piece, src, shape, target, W, H, flip);
    if (fit) { gx = fit.gx; gy = fit.gy; }
  }
  for (let y = Math.max(0, target.y0); y < Math.min(H, target.y1); y++) for (let x = Math.max(0, target.x0); x < Math.min(W, target.x1); x++) {
    const tx = (flip ? target.x1 - 1 - x + 0.5 : x - target.x0 + 0.5) / tw, ty = (y - target.y0 + 0.5) / th;
    const u = gx(tx) * (src.x1 - src.x0) + src.x0 - 0.5, v = gy(ty) * (src.y1 - src.y0) + src.y0 - 0.5;
    const ux = Math.floor(u), vy = Math.floor(v), fx = u - ux, fy = v - vy;
    const px = (c: number) => (at(ux, vy, c) * (1 - fx) + at(ux + 1, vy, c) * fx) * (1 - fy) + (at(ux, vy + 1, c) * (1 - fx) + at(ux + 1, vy + 1, c) * fx) * fy;
    const a = px(3) / 255;
    if (a < 0.5) continue;
    const p = y * W + x, i = p * 4;
    // colour un-premultiplied over the edge, so no dark or light fringe
    colour.data[i] = px(0); colour.data[i + 1] = px(1); colour.data[i + 2] = px(2);
    alpha[p] = 1;
  }
  return { colour, alpha };
}

/**
 * The piece's upholstery in a new colour, keeping its light and texture: the library pieces are photographed in
 * neutral light grey, so the near-grey pixels are the fabric (wood, metal and dark legs keep their own colour).
 */
export function recolour(colour: Rgba, alpha: Float32Array, hex: string): Rgba {
  const fabric = new Float32Array(alpha.length), d = colour.data;
  for (let p = 0; p < alpha.length; p++) {
    if (alpha[p] < 0.5) continue;
    const i = p * 4, r = d[i], g = d[i + 1], b = d[i + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx > 70 && (mx - mn) / mx < 0.16) fabric[p] = 1;
  }
  const out = dyeSurface(colour, fabric, hex);
  // dyeSurface returns the whole picture: keep it on black
  for (let p = 0; p < alpha.length; p++) if (alpha[p] < 0.5) { const i = p * 4; out.data[i] = out.data[i + 1] = out.data[i + 2] = 0; out.data[i + 3] = 255; }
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
): { colour: Rgba; alpha: Float32Array; shadow: Rgba } {
  const alpha = new Float32Array(piece.alpha), colour: Rgba = { ...piece.colour, data: new Uint8ClampedArray(piece.colour.data) }, shadow: Rgba = { ...piece.shadow, data: new Uint8ClampedArray(piece.shadow.data) };
  const other = ids.keys.map((k) => k !== self && standing(k));
  for (let p = 0; p < alpha.length; p++) {
    const n = ids.data[p];
    if (!n || !other[n - 1]) continue;
    const i = p * 4;
    if (alpha[p] >= 0.5 && (!within || within[p])) { alpha[p] = 0; colour.data[i] = colour.data[i + 1] = colour.data[i + 2] = 0; }
    shadow.data[i] = shadow.data[i + 1] = shadow.data[i + 2] = 255;
  }
  return { colour, alpha, shadow };
}
