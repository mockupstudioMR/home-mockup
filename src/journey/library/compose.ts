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

/**
 * The piece (a transparent picture) drawn into `target` on a W × H canvas: its opaque box stretched to the target
 * box (the piece's 3D box seen by the same camera: only its size changes). Bilinear, so edges stay smooth; a pixel
 * is the piece from half alpha on. Returns the piece on black and where it is (0–1).
 */
export function placePiece(piece: Rgba, target: PxBox, W: number, H: number, flip = false): { colour: Rgba; alpha: Float32Array } {
  const colour: Rgba = { data: new Uint8ClampedArray(W * H * 4), width: W, height: H };
  const alpha = new Float32Array(W * H);
  for (let i = 3; i < colour.data.length; i += 4) colour.data[i] = 255;
  const src = opaqueBox(piece);
  if (!src) return { colour, alpha };
  const sx = (src.x1 - src.x0) / Math.max(1, target.x1 - target.x0), sy = (src.y1 - src.y0) / Math.max(1, target.y1 - target.y0);
  const d = piece.data, pw = piece.width;
  const at = (x: number, y: number, c: number) => d[(Math.min(piece.height - 1, Math.max(0, y)) * pw + Math.min(pw - 1, Math.max(0, x))) * 4 + c];
  for (let y = Math.max(0, target.y0); y < Math.min(H, target.y1); y++) for (let x = Math.max(0, target.x0); x < Math.min(W, target.x1); x++) {
    const u = (flip ? target.x1 - 1 - x + 0.5 : x - target.x0 + 0.5) * sx + src.x0 - 0.5, v = (y - target.y0 + 0.5) * sy + src.y0 - 0.5;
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
