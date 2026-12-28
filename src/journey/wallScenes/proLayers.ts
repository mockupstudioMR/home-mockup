/**
 * Layers built the way the Generator PRO showroom builds them (ShowroomConfigurator.svelte): an empty-room
 * background, and for every piece two full-size images drawn in order on top of it:
 *   - a SHADOW image: black where the piece is, soft grey where it casts its shadow, white everywhere else,
 *     drawn with MULTIPLY (so the room under the piece goes black and its contact shadow darkens the floor);
 *   - a COLOUR image: the piece itself on black, drawn with LIGHTEN (so only the piece shows).
 * This is PRO's own composite model, kept as it is. The piece's edge is hard (the photo's own mixed edge pixel is
 * dropped, see cleanEdge), so lighten draws no dark rim and no rim of the old wall colour travels with the piece;
 * edge pixels that are clearly the piece stay, so thin legs and rockers aren't trimmed away.
 * Walls and floor are ordinary see-through layers cut from the empty room. Every outline comes from
 * segmentation of the photo itself (segment-photo), never from the 3D guide, which the AI photo doesn't match
 * pixel for pixel.
 *
 * Pure functions on raw RGBA pixels (see layers.ts), so they run in the browser and in tests alike.
 */
import { dropSpecks, feather, morph, type PxBox, type Rgba } from "./layers";

const lum = (img: Rgba, i: number) => img.data[i] * 0.299 + img.data[i + 1] * 0.587 + img.data[i + 2] * 0.114;

export type ProPiece = {
  /** 0 or 1 per pixel: where the piece itself is (full picture size). */
  alpha: Float32Array;
  /** Black on the piece, grey where it shades the room, white elsewhere. Draw with multiply. */
  shadow: Rgba;
  /** The piece itself on black. Draw with lighten, over its shadow. */
  colour: Rgba;
  /** The area it covers, with its shadow. */
  box: PxBox;
  /** How much of the piece's own (guide) area it fills. */
  cover: number;
  /** It runs past the area it may use: too big for its place. */
  clipped: boolean;
  /** Soft edges (compose.ts featherEdge): its colour image is added over its shadow ("lighter"), not lightened. */
  soft?: boolean;
};

/** City-block distance (in pixels) of every pixel of `area` to the nearest pixel where `m` is set. */
function distanceTo(m: Float32Array, w: number, area: PxBox): Float32Array {
  const d = new Float32Array(m.length).fill(1e9);
  for (let y = area.y0; y < area.y1; y++) for (let x = area.x0; x < area.x1; x++) {
    const p = y * w + x;
    if (m[p] >= 0.5) { d[p] = 0; continue; }
    if (x > area.x0) d[p] = Math.min(d[p], d[p - 1] + 1);
    if (y > area.y0) d[p] = Math.min(d[p], d[p - w] + 1);
  }
  for (let y = area.y1 - 1; y >= area.y0; y--) for (let x = area.x1 - 1; x >= area.x0; x--) {
    const p = y * w + x;
    if (x < area.x1 - 1) d[p] = Math.min(d[p], d[p + 1] + 1);
    if (y < area.y1 - 1) d[p] = Math.min(d[p], d[p + w] + 1);
  }
  return d;
}

/**
 * One piece, from a photo that shows it, the empty room (`plate`) and the piece's outline on that photo (`mask`,
 * from segmentation of the photo itself, 0–1). `core` is where the piece should be; `area` how far it and its
 * shadow may reach. `others`: where the other pieces are on the photo, so they are never taken for its shadow.
 * Its cast shadow is only the darkening right around the piece, after the empty room's overall brightness is
 * brought to the photo's, and it fades out well before the edge of `area`.
 */
/**
 * `wall` (optional, 0–1): where the photo shows the wall itself (wallPaint.wallMask). Segmentation outlines are
 * soft blobs; any wall inside one would be drawn with the piece (multiply blacks it out, lighten brings the photo
 * back) and show the old wall colour round the piece over a new one. Those pixels are taken out last, after the
 * hole filling, so wall seen through an armrest or under a table stays out too.
 */
export function proPiece(photo: Rgba, plate: Rgba, mask: Float32Array, core: PxBox, area: PxBox, others?: Float32Array, wall?: Float32Array): ProPiece {
  const { width: w, height: h } = photo;
  let m: Float32Array = new Float32Array(w * h);
  for (let y = area.y0; y < area.y1; y++) for (let x = area.x0; x < area.x1; x++) { const p = y * w + x; if (mask[p] >= 0.5) m[p] = 1; }
  const r = Math.max(1, Math.round(Math.min(core.x1 - core.x0, core.y1 - core.y0) / 120));
  m = morph(morph(m, w, area, r, true), w, area, r, false); // close hairline gaps
  const closed = m;
  m = dropSpecks(m, w, area, Math.max(30, Math.round((core.x1 - core.x0) * (core.y1 - core.y0) * 0.002)));
  // only what joins up with the piece's own area
  const keep = new Float32Array(w * h), stack: number[] = [];
  for (let y = core.y0; y < core.y1; y++) for (let x = core.x0; x < core.x1; x++) { const p = y * w + x; if (m[p] >= 0.5 && !keep[p]) { keep[p] = 1; stack.push(p); } }
  while (stack.length) {
    const p = stack.pop()!, x = p % w, y = (p - x) / w;
    for (const q of [x > area.x0 ? p - 1 : -1, x < area.x1 - 1 ? p + 1 : -1, y > area.y0 ? p - w : -1, y < area.y1 - 1 ? p + w : -1]) if (q >= 0 && !keep[q] && m[q] >= 0.5) { keep[q] = 1; stack.push(q); }
  }
  m = openRoomHoles(photo, plate, keep, fillHoles(keep, w, area), w, area);
  // closing only bridges hairline gaps: a bridged pixel where the photo still shows the empty room (unchanged, or
  // only evenly darkened by the piece's shadow) is a real gap (the wall seen between a sideboard and its plinth,
  // between slats), not the piece. Holes filled whole (a cushion in the wall's colour) stay.
  for (let y = area.y0; y < area.y1; y++) for (let x = area.x0; x < area.x1; x++) {
    const p = y * w + x;
    if (m[p] < 0.5 || mask[p] >= 0.5 || closed[p] < 0.5) continue;
    if (!sameAsRoom(photo, plate, p)) continue;
    // and unlike the piece on either side of it (a chair in its desk's colour, bridged over the desk, stays)
    let like = false;
    for (let dy = -1; dy <= 1 && !like; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy, q = yy * w + xx;
      if ((dx || dy) && xx >= area.x0 && xx < area.x1 && yy >= area.y0 && yy < area.y1 && mask[q] >= 0.5 && maxDiff(photo, p, q) <= 2 * ROOM_NOISE) { like = true; break; }
    }
    if (!like) m[p] = 0;
  }
  if (wall) for (let y = area.y0; y < area.y1; y++) for (let x = area.x0; x < area.x1; x++) { const p = y * w + x; if (wall[p] >= 0.5) m[p] = 0; }
  if (others) m = dropOthersColours(photo, m, others, w, area);
  if (others) m = splitOverlap(photo, m, others, w, area, r + 2);
  // a hard edge inside the outline: the photo's mixed edge pixel (part piece, part old wall) is left out, but an
  // edge pixel that is clearly the piece stays, so thin legs, frames and rockers (2–3 px) survive. Segmentation
  // outlines run a pixel or two past the piece (and closing them above adds up to r more), so the edge is peeled
  // ring by ring, r + 1 rings deep: a ring that is the room is dropped, a ring that is the piece stops nothing
  const alpha = peelEdge(photo, plate, m, w, area, r + 1);
  let inCore = 0, x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let y = area.y0; y < area.y1; y++) for (let x = area.x0; x < area.x1; x++) if (alpha[y * w + x] >= 0.5) {
    if (x >= core.x0 && x < core.x1 && y >= core.y0 && y < core.y1) inCore++;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const cover = inCore / Math.max(1, (core.x1 - core.x0) * (core.y1 - core.y0));
  const clipped = x1 >= 0 && ((x0 <= area.x0 && area.x0 > 0) || (x1 >= area.x1 - 1 && area.x1 < w) || (y0 <= area.y0 && area.y0 > 0));

  // the cast shadow: how much darker the photo is than the empty room, right around the piece only
  const near = morph(m, w, area, 1, true);
  const other = others ? morph(others.map((v, p) => (v >= 0.5 && near[p] < 0.5 ? 1 : 0)), w, area, 2 * r + 1, true) : null;
  const dist = distanceTo(near, w, area);
  const reach = Math.max(8, Math.round(Math.min(core.x1 - core.x0, core.y1 - core.y0) * 0.5));
  const raw = (p: number) => (lum(photo, p * 4) + 6) / (lum(plate, p * 4) + 6);
  // the empty room is a separate AI picture, never exactly as bright: compare like with like. Shadows only
  // darken, so the brighter part of the room around the piece (its upper quarter) is the unshaded reference.
  const ref: number[] = [];
  for (let y = area.y0; y < area.y1; y += 2) for (let x = area.x0; x < area.x1; x += 2) {
    const p = y * w + x;
    if (near[p] < 0.5 && !(other && other[p] >= 0.5)) ref.push(raw(p));
  }
  ref.sort((a, b) => a - b);
  const gain = ref.length >= 20 ? Math.min(1.25, Math.max(0.8, ref[Math.floor(ref.length * 0.75)])) : 1;
  const weight = new Float32Array(w * h), num = new Float32Array(w * h);
  for (let y = area.y0; y < area.y1; y++) for (let x = area.x0; x < area.x1; x++) {
    const p = y * w + x;
    if (near[p] >= 0.5 || (other && other[p] >= 0.5)) continue;
    weight[p] = 1; num[p] = Math.min(1, raw(p) / gain);
  }
  const sw = feather(weight, w, area, 2), sn = feather(num, w, area, 2);
  const shadow: Rgba = { data: new Uint8ClampedArray(w * h * 4).fill(255), width: w, height: h };
  const colour: Rgba = { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
  for (let y = area.y0; y < area.y1; y++) for (let x = area.x0; x < area.x1; x++) {
    const p = y * w + x, i = p * 4;
    colour.data[i + 3] = 255; // black around the piece: lighten leaves the room as it is
    if (alpha[p] >= 0.5) {
      shadow.data[i] = shadow.data[i + 1] = shadow.data[i + 2] = 0;
      colour.data[i] = photo.data[i]; colour.data[i + 1] = photo.data[i + 1]; colour.data[i + 2] = photo.data[i + 2];
      continue;
    }
    if (sw[p] <= 0.05 || (other && other[p] >= 0.5)) continue;
    const soft = sn[p] / sw[p];
    if (soft >= 0.985) continue; // ignore tiny differences
    // full strength next to the piece, gone at `reach`, and never reaching the edge of its area
    const d = dist[p], fade = d <= reach / 2 ? 1 : Math.max(0, 1 - (d - reach / 2) / (reach / 2));
    const edge = Math.min(1, Math.min(x - area.x0, area.x1 - 1 - x, y - area.y0, area.y1 - 1 - y) / 4);
    const k = 1 - (1 - Math.max(0.35, soft)) * fade * edge;
    shadow.data[i] = shadow.data[i + 1] = shadow.data[i + 2] = Math.round(255 * k);
  }
  const box = x1 < 0 ? core : { x0: Math.max(area.x0, x0 - 2 * r), y0: Math.max(area.y0, y0 - 2 * r), x1: Math.min(area.x1, x1 + 2 * r + 1), y1: Math.min(area.y1, y1 + 2 * r + 1) };
  return { alpha, shadow, colour, box, cover, clipped };
}

/**
 * The piece without its mixed edge pixels. An edge pixel of the outline is kept only if it is about as far from the
 * empty room (at that spot) as the piece's inside next to it is: then it is the piece, not a blend with the old
 * background. A pixel with no inside next to it (a leg or rocker 1–2 px wide) is kept if it clearly isn't the room.
 */
function cleanEdge(photo: Rgba, plate: Rgba, m: Float32Array, w: number, area: PxBox, dropShaded: boolean): Float32Array {
  const inner = morph(m, w, area, 1, false);
  const out = new Float32Array(inner);
  const far = (img: Rgba, q: number, p: number) => Math.max(Math.abs(img.data[q * 4] - plate.data[p * 4]), Math.abs(img.data[q * 4 + 1] - plate.data[p * 4 + 1]), Math.abs(img.data[q * 4 + 2] - plate.data[p * 4 + 2]));
  for (let y = area.y0; y < area.y1; y++) for (let x = area.x0; x < area.x1; x++) {
    const p = y * w + x;
    if (m[p] < 0.5 || inner[p] >= 0.5) continue;
    const d = far(photo, p, p);
    let n = 0, din = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if ((dx || dy) && xx >= area.x0 && xx < area.x1 && yy >= area.y0 && yy < area.y1 && inner[yy * w + xx] >= 0.5) { n++; din += far(photo, yy * w + xx, p); }
    }
    // the room in the piece's contact shadow (the empty room there, only darker: same colour, evenly scaled)
    if (n && dropShaded && shaded(photo, plate, p) <= SHADED_ROOM) continue;
    if (n ? d >= 20 && d >= 0.75 * (din / n) : d >= 30) out[p] = 1;
  }
  return out;
}

/** cleanEdge ring after ring (`rings` deep): drops a band of room round the piece wider than one pixel. */
export function peelEdge(photo: Rgba, plate: Rgba, m: Float32Array, w: number, area: PxBox, rings: number): Float32Array {
  // a piece that itself looks like the room darkened (a grey sofa on a pale wall) keeps every such edge pixel;
  // judged on the outline's inside, past the rings that may be peeled
  const inside = morph(m, w, area, rings + 1, false);
  let all = 0, like = 0;
  for (let y = area.y0; y < area.y1; y++) for (let x = area.x0; x < area.x1; x++) {
    const p = y * w + x;
    if (inside[p] >= 0.5) { all++; if (shaded(photo, plate, p) <= 2 * SHADED_ROOM) like++; }
  }
  const dropShaded = like <= 0.25 * all;
  let out = m;
  for (let k = 0; k < rings; k++) out = cleanEdge(photo, plate, out, w, area, dropShaded);
  return out;
}

/** How unlike the empty room, darkened to the photo's brightness there (down to SHADOW_MIN), a pixel is. */
function shaded(photo: Rgba, plate: Rgba, p: number, min = SHADOW_MIN): number {
  const a = photo.data, b = plate.data, i = p * 4;
  const bb = b[i] * b[i] + b[i + 1] * b[i + 1] + b[i + 2] * b[i + 2];
  if (!bb) return Infinity;
  const k = (a[i] * b[i] + a[i + 1] * b[i + 1] + a[i + 2] * b[i + 2]) / bb;
  if (k < min || k > 0.97) return Infinity; // not darker than the room: no shadow (the edge rule decides)
  return Math.max(Math.abs(a[i] - k * b[i]), Math.abs(a[i + 1] - k * b[i + 1]), Math.abs(a[i + 2] - k * b[i + 2]));
}
const SHADOW_MIN = 0.45, SHADED_ROOM = 8, DEEP_SHADOW = 0.2;

/** The photo shows the empty room here: the same within the noise of a redrawn picture, or only evenly darkened. */
function sameAsRoom(photo: Rgba, plate: Rgba, p: number): boolean {
  const a = photo.data, b = plate.data, i = p * 4;
  return Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) <= ROOM_NOISE;
}
const ROOM_NOISE = 16;
const maxDiff = (img: Rgba, p: number, q: number) => { const d = img.data, i = p * 4, j = q * 4; return Math.max(Math.abs(d[i] - d[j]), Math.abs(d[i + 1] - d[j + 1]), Math.abs(d[i + 2] - d[j + 2])); };

/** A few colours that sum up a set of pixels (k-means on up to ~6000 samples). */
function paletteOf(img: Rgba, pick: (p: number) => boolean, area: PxBox): number[][] {
  const { width: w, data: d } = img, samples: number[][] = [];
  const stride = Math.max(1, Math.round(Math.sqrt(((area.x1 - area.x0) * (area.y1 - area.y0)) / 6000)));
  for (let y = area.y0; y < area.y1; y += stride) for (let x = area.x0; x < area.x1; x += stride) { const p = y * w + x; if (pick(p)) samples.push([d[p * 4], d[p * 4 + 1], d[p * 4 + 2]]); }
  if (samples.length < 40) return [];
  const k = Math.min(6, Math.floor(samples.length / 10));
  let cs = Array.from({ length: k }, (_, i) => [...samples[Math.floor(((i + 0.5) * samples.length) / k)]]);
  for (let it = 0; it < 8; it++) {
    const sum = cs.map(() => [0, 0, 0, 0]);
    for (const s of samples) {
      let bi = 0, bd = Infinity;
      cs.forEach((c, i) => { const dd = (c[0] - s[0]) ** 2 + (c[1] - s[1]) ** 2 + (c[2] - s[2]) ** 2; if (dd < bd) { bd = dd; bi = i; } });
      sum[bi][0] += s[0]; sum[bi][1] += s[1]; sum[bi][2] += s[2]; sum[bi][3]++;
    }
    cs = cs.map((c, i) => (sum[i][3] ? [sum[i][0] / sum[i][3], sum[i][1] / sum[i][3], sum[i][2] / sum[i][3]] : c));
  }
  return cs;
}

/**
 * Where this piece's outline and another piece's overlap (segmentation blobs reach past their pieces, and close
 * the gap between a table leg and the chair next to it), a pixel in the other piece's colours and clearly not in
 * this piece's own is the other piece: it leaves this outline. Pieces in the same colours keep everything.
 */
function dropOthersColours(photo: Rgba, m: Float32Array, others: Float32Array, w: number, area: PxBox): Float32Array {
  const own = paletteOf(photo, (p) => m[p] >= 0.5 && others[p] < 0.5, area);
  const oth = paletteOf(photo, (p) => others[p] >= 0.5 && m[p] < 0.5, area);
  if (!own.length || !oth.length) return m;
  const d = photo.data, dist = (cs: number[][], i: number) => Math.sqrt(Math.min(...cs.map((c) => (c[0] - d[i]) ** 2 + (c[1] - d[i + 1]) ** 2 + (c[2] - d[i + 2]) ** 2)));
  const out = new Float32Array(m);
  for (let y = area.y0; y < area.y1; y++) for (let x = area.x0; x < area.x1; x++) {
    const p = y * w + x;
    if (m[p] < 0.5 || others[p] < 0.5) continue;
    const dOwn = dist(own, p * 4), dOth = dist(oth, p * 4);
    if (dOwn > 30 && dOth * 2 < dOwn) out[p] = 0;
  }
  return out;
}

/**
 * Where this outline and another one overlap only by their rims (outlines run a pixel or two past their pieces,
 * and pieces in the same colours can't be told apart by colour), the band is split down its middle: a pixel nearer
 * to this outline's border than to the other's goes to the other piece. Only within `rim` of this border and 2 ×
 * `rim` of the other's, so a leg standing in front of another piece (deep inside its outline) is never taken, and
 * only a pixel in the other piece's colours (where colours tell the pieces apart, dropOthersColours has decided).
 */
function splitOverlap(photo: Rgba, m: Float32Array, others: Float32Array, w: number, area: PxBox, rim: number): Float32Array {
  const oth = paletteOf(photo, (p) => others[p] >= 0.5 && m[p] < 0.5, area);
  if (!oth.length) return m;
  const d = photo.data, likeOther = (i: number) => Math.min(...oth.map((c) => (c[0] - d[i]) ** 2 + (c[1] - d[i + 1]) ** 2 + (c[2] - d[i + 2]) ** 2)) <= 30 * 30;
  const outside = (a: Float32Array) => a.map((v) => (v >= 0.5 ? 0 : 1));
  const dIn = distanceTo(outside(m), w, area), dOther = distanceTo(outside(others), w, area);
  const out = new Float32Array(m);
  for (let y = area.y0; y < area.y1; y++) for (let x = area.x0; x < area.x1; x++) {
    const p = y * w + x;
    if (m[p] < 0.5 || others[p] < 0.5) continue;
    if (dIn[p] <= rim && dOther[p] <= 2 * rim && dOther[p] > dIn[p] && likeOther(p * 4)) out[p] = 0;
  }
  return out;
}

/**
 * Of the holes filled in a shape (`filled` over `m`), the ones that show the empty room are opened again: the wall
 * seen through a chair's back or between a shelf's boards, which would travel with the piece as a block of the old
 * wall. The room there is the empty room in one even light (the piece's shadow may fall on it): nearly every pixel of
 * the hole within the noise of a redrawn picture, and their mean right on it. A cushion near the wall's colour keeps
 * its place: it has its own shading, and its mean is off the wall's.
 */
function openRoomHoles(photo: Rgba, plate: Rgba, m: Float32Array, filled: Float32Array, w: number, area: PxBox): Float32Array {
  const out = new Float32Array(filled), seen = new Uint8Array(m.length), a = photo.data, b = plate.data;
  for (let y0 = area.y0; y0 < area.y1; y0++) for (let x0 = area.x0; x0 < area.x1; x0++) {
    const p0 = y0 * w + x0;
    if (seen[p0] || filled[p0] < 0.5 || m[p0] >= 0.5) continue;
    const hole = [p0];
    seen[p0] = 1;
    for (let k = 0; k < hole.length; k++) {
      const p = hole[k], x = p % w, y = (p - x) / w;
      for (const q of [x > area.x0 ? p - 1 : -1, x < area.x1 - 1 ? p + 1 : -1, y > area.y0 ? p - w : -1, y < area.y1 - 1 ? p + w : -1]) if (q >= 0 && !seen[q] && filled[q] >= 0.5 && m[q] < 0.5) { seen[q] = 1; hole.push(q); }
    }
    if (hole.length < 9) continue; // a pinprick: the piece
    let same = 0;
    const lean = [0, 0, 0];
    for (const p of hole) {
      if (sameAsRoom(photo, plate, p) || shaded(photo, plate, p) <= SHADED_ROOM) same++;
      const i = p * 4, bb = b[i] * b[i] + b[i + 1] * b[i + 1] + b[i + 2] * b[i + 2], k = bb ? Math.min(1, (a[i] * b[i] + a[i + 1] * b[i + 1] + a[i + 2] * b[i + 2]) / bb) : 1;
      for (let c = 0; c < 3; c++) lean[c] += a[i + c] - k * b[i + c];
    }
    if (same >= 0.9 * hole.length && Math.max(...lean.map((v) => Math.abs(v / hole.length))) <= HOLE_LEAN) for (const p of hole) out[p] = 0;
  }
  return out;
}
const HOLE_LEAN = 3;

/** Fill the holes of a shape (a cushion the colour of the wall): whatever the outside can't reach is inside. */
function fillHoles(m: Float32Array, w: number, area: PxBox): Float32Array {
  const out = new Float32Array(m.length), seen = new Uint8Array(m.length), stack: number[] = [];
  const push = (p: number) => { if (!seen[p] && m[p] < 0.5) { seen[p] = 1; stack.push(p); } };
  for (let x = area.x0; x < area.x1; x++) { push(area.y0 * w + x); push((area.y1 - 1) * w + x); }
  for (let y = area.y0; y < area.y1; y++) { push(y * w + area.x0); push(y * w + area.x1 - 1); }
  while (stack.length) {
    const p = stack.pop()!, x = p % w, y = (p - x) / w;
    if (x > area.x0) push(p - 1); if (x < area.x1 - 1) push(p + 1); if (y > area.y0) push(p - w); if (y < area.y1 - 1) push(p + w);
  }
  for (let y = area.y0; y < area.y1; y++) for (let x = area.x0; x < area.x1; x++) { const p = y * w + x; out[p] = seen[p] ? 0 : 1; }
  return out;
}

/** A wall or floor variant, cut to its own surface (`mask`, 0–1, from segmentation of the empty room). */
export function surfaceLayer(img: Rgba, mask: Float32Array, grow = 2): Rgba {
  const { width: w, height: h } = img;
  const full: PxBox = { x0: 0, y0: 0, x1: w, y1: h };
  let m: Float32Array = new Float32Array(w * h);
  for (let p = 0; p < m.length; p++) if (mask[p] >= 0.5) m[p] = 1;
  m = feather(morph(m, w, full, grow, true), w, full, 1);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let p = 0; p < w * h; p++) { const i = p * 4; out[i] = img.data[i]; out[i + 1] = img.data[i + 1]; out[i + 2] = img.data[i + 2]; out[i + 3] = Math.round(255 * Math.min(1, m[p])); }
  return { data: out, width: w, height: h };
}

/** Draw a piece over a picture, as the viewer does (Generator PRO): multiply the shadow, then lighten the piece. */
export function drawPro(under: Rgba, piece: { shadow: Rgba; colour: Rgba; soft?: boolean }): Rgba {
  const out = new Uint8ClampedArray(under.data);
  // a soft-edged piece ("pro-soft"): its colour image is added over the shadowed room (it is premultiplied)
  if (piece.soft) {
    for (let i = 0; i < out.length; i += 4) for (let c = 0; c < 3; c++) out[i + c] = Math.round((under.data[i + c] * piece.shadow.data[i + c]) / 255) + piece.colour.data[i + c];
    return { data: out, width: under.width, height: under.height };
  }
  for (let i = 0; i < out.length; i += 4) {
    const a = piece.colour.data[i + 3] / 255;
    for (let c = 0; c < 3; c++) {
      const v = Math.round((under.data[i + c] * piece.shadow.data[i + c]) / 255);
      out[i + c] = Math.round(v * (1 - a) + Math.max(v, piece.colour.data[i + c]) * a);
    }
  }
  return { data: out, width: under.width, height: under.height };
}

/**
 * Grows a surface by its own colours: sampled from `isSource` pixels (rows from `yMin` down), grouped into a few
 * colours (patterns work), then grown from those pixels into `canTake` pixels of the same colours with small
 * steps between neighbours, so an object's edge stops it. Returns the pixels taken (0/1).
 * `alsoIn` (optional, same size): a pixel is taken only where this picture shows the surface's colours too (the
 * empty room: a piece in the rug's colour stands where the empty room shows the bare floor or wall).
 */
export function growByColours(img: Rgba, isSource: (p: number) => boolean, canTake: (p: number) => boolean, area: PxBox, yMin: number, alsoIn?: Rgba): Float32Array {
  const { width: w, data: d } = img;
  const out = new Float32Array(w * img.height);
  const samples: number[][] = [];
  const y0 = Math.max(area.y0, yMin);
  const stride = Math.max(1, Math.round(Math.sqrt(((area.x1 - area.x0) * (area.y1 - y0)) / 6000)));
  for (let y = y0; y < area.y1; y += stride) for (let x = area.x0; x < area.x1; x += stride) {
    const p = y * w + x;
    if (isSource(p)) samples.push([d[p * 4], d[p * 4 + 1], d[p * 4 + 2]]);
  }
  if (samples.length < 40) return out;
  const k = Math.min(6, Math.floor(samples.length / 10));
  let cs = Array.from({ length: k }, (_, i) => [...samples[Math.floor(((i + 0.5) * samples.length) / k)]]);
  for (let it = 0; it < 8; it++) {
    const sum = cs.map(() => [0, 0, 0, 0]);
    for (const s of samples) {
      let bi = 0, bd = Infinity;
      cs.forEach((c, i) => { const dd = (c[0] - s[0]) ** 2 + (c[1] - s[1]) ** 2 + (c[2] - s[2]) ** 2; if (dd < bd) { bd = dd; bi = i; } });
      sum[bi][0] += s[0]; sum[bi][1] += s[1]; sum[bi][2] += s[2]; sum[bi][3]++;
    }
    cs = cs.map((c, i) => (sum[i][3] ? [sum[i][0] / sum[i][3], sum[i][1] / sum[i][3], sum[i][2] / sum[i][3]] : c));
  }
  let spread = 0;
  for (const s of samples) spread += Math.sqrt(Math.min(...cs.map((c) => (c[0] - s[0]) ** 2 + (c[1] - s[1]) ** 2 + (c[2] - s[2]) ** 2)));
  const T = Math.max(18, Math.min(40, (spread / samples.length) * 2.2));
  const near = (p: number) => { const i = p * 4; return Math.min(...cs.map((c) => (c[0] - d[i]) ** 2 + (c[1] - d[i + 1]) ** 2 + (c[2] - d[i + 2]) ** 2)) < T * T; };
  // the empty room is a separate picture (unshaded, never pixel-exact): the same surface colour, a wider tolerance
  const e = alsoIn?.data, T2 = (T * 1.5) ** 2;
  const there = (p: number) => {
    if (!e) return true;
    const i = p * 4;
    let bi = 0, bd = Infinity;
    cs.forEach((c, k) => { const dd = (c[0] - d[i]) ** 2 + (c[1] - d[i + 1]) ** 2 + (c[2] - d[i + 2]) ** 2; if (dd < bd) { bd = dd; bi = k; } });
    // the same colour of the surface (the rug, not the floor beside it), in shadow or not: the photo's floor under
    // a table is darker than the empty room's
    const c = cs[bi], ee = e[i] ** 2 + e[i + 1] ** 2 + e[i + 2] ** 2;
    const k = ee ? Math.min(1.1, Math.max(0.3, (c[0] * e[i] + c[1] * e[i + 1] + c[2] * e[i + 2]) / ee)) : 1;
    return (c[0] - k * e[i]) ** 2 + (c[1] - k * e[i + 1]) ** 2 + (c[2] - k * e[i + 2]) ** 2 < T2;
  };
  const step = (p: number, q: number) => Math.max(Math.abs(d[p * 4] - d[q * 4]), Math.abs(d[p * 4 + 1] - d[q * 4 + 1]), Math.abs(d[p * 4 + 2] - d[q * 4 + 2]));
  const STEP = Math.max(16, Math.min(34, T));
  // with the empty room: the surface in a deep shadow (darker than any colour sampled round the piece, where two
  // pieces' shadows meet under a table) is taken too, where the photo is the empty room there evenly darkened and
  // the empty room shows the surface; but never a pixel in the piece's own colours (dark wood legs on an oak floor
  // look like the floor in shadow), taken from what the photo shows inside the outline that isn't the surface
  const scaledOff = (a: ArrayLike<number>, i: number, c: ArrayLike<number>, j: number) => {
    const cc = c[j] ** 2 + c[j + 1] ** 2 + c[j + 2] ** 2;
    if (!cc) return Infinity;
    const k = (a[i] * c[j] + a[i + 1] * c[j + 1] + a[i + 2] * c[j + 2]) / cc;
    if (k < DEEP_SHADOW || k > 0.97) return Infinity;
    return Math.max(Math.abs(a[i] - k * c[j]), Math.abs(a[i + 1] - k * c[j + 1]), Math.abs(a[i + 2] - k * c[j + 2]));
  };
  // "the empty room shows the surface": against the empty room's own colours at the sampled spots, not the photo's
  // (those include the shadows round the piece, so a rug lit in the empty room fell outside them under a bed's foot)
  const plateCs = e ? surfaceColours(alsoIn!, isSource, area, y0) : [];
  const plateShows = (i: number) => Math.min(...cs.concat(plateCs).map((c) => (c[0] - e![i]) ** 2 + (c[1] - e![i + 1]) ** 2 + (c[2] - e![i + 2]) ** 2)) < T2;
  const shadowed = (p: number) => { const i = p * 4; return scaledOff(d, i, e!, i) <= 1.5 * SHADED_ROOM && plateShows(i); };
  const own = e ? paletteOf(img, (p) => canTake(p) && !(near(p) && there(p)) && !shadowed(p), area) : [];
  const darker = (p: number) => {
    if (!own.length || !shadowed(p)) return false;
    const i = p * 4;
    return Math.min(...own.map((c) => (c[0] - d[i]) ** 2 + (c[1] - d[i + 1]) ** 2 + (c[2] - d[i + 2]) ** 2)) >= T * T;
  };
  const ok = (q: number) => canTake(q) && ((near(q) && there(q)) || darker(q));
  const stack: number[] = [];
  for (let y = Math.max(area.y0 + 1, y0); y < area.y1 - 1; y++) for (let x = area.x0 + 1; x < area.x1 - 1; x++) {
    const p = y * w + x;
    if (!isSource(p)) continue;
    for (const q of [p - 1, p + 1, p - w, p + w]) if (!out[q] && ok(q) && step(p, q) <= STEP) { out[q] = 1; stack.push(q); }
  }
  while (stack.length) {
    const p = stack.pop()!, x = p % w, y = (p - x) / w;
    for (const q of [x > area.x0 ? p - 1 : -1, x < area.x1 - 1 ? p + 1 : -1, y > y0 ? p - w : -1, y < area.y1 - 1 ? p + w : -1]) {
      if (q >= 0 && !out[q] && ok(q) && step(p, q) <= STEP) { out[q] = 1; stack.push(q); }
    }
  }
  return out;
}

/** A picture's few colours (k-means, as growByColours groups them) at the `isSource` pixels from row `y0` down. */
function surfaceColours(img: Rgba, isSource: (p: number) => boolean, area: PxBox, y0: number): number[][] {
  const { width: w, data: d } = img, samples: number[][] = [];
  const stride = Math.max(1, Math.round(Math.sqrt(((area.x1 - area.x0) * (area.y1 - y0)) / 6000)));
  for (let y = y0; y < area.y1; y += stride) for (let x = area.x0; x < area.x1; x += stride) { const p = y * w + x; if (isSource(p)) samples.push([d[p * 4], d[p * 4 + 1], d[p * 4 + 2]]); }
  if (samples.length < 40) return [];
  const k = Math.min(6, Math.floor(samples.length / 10));
  let cs = Array.from({ length: k }, (_, i) => [...samples[Math.floor(((i + 0.5) * samples.length) / k)]]);
  for (let it = 0; it < 8; it++) {
    const sum = cs.map(() => [0, 0, 0, 0]);
    for (const s of samples) {
      let bi = 0, bd = Infinity;
      cs.forEach((c, i) => { const dd = (c[0] - s[0]) ** 2 + (c[1] - s[1]) ** 2 + (c[2] - s[2]) ** 2; if (dd < bd) { bd = dd; bi = i; } });
      sum[bi][0] += s[0]; sum[bi][1] += s[1]; sum[bi][2] += s[2]; sum[bi][3]++;
    }
    cs = cs.map((c, i) => (sum[i][3] ? [sum[i][0] / sum[i][3], sum[i][1] / sum[i][3], sum[i][2] / sum[i][3]] : c));
  }
  return cs;
}

/**
 * The floor or a rug seen inside a standing piece's outline (between a table's legs, under a chair): those
 * pixels would be drawn with the piece and show the old floor or rug over a new one. Found by the surface's own
 * colours (growByColours), sampled just outside the piece and grown into the lower part of its outline.
 * Returns the pixels to take out (0/1).
 *
 * `blob`: the piece's outline; `surface`: where the floor or rugs are (0–1); `others`: other standing pieces;
 * `plate` (optional): the empty room. Only where it shows the floor or rug too is a pixel taken, so a piece in the
 * rug's colours (an armchair at the rug's edge) keeps its lower part.
 */
export function flatIntrusion(img: Rgba, blob: Float32Array, surface: Float32Array, others: Float32Array | undefined, area: PxBox, plate?: Rgba): Float32Array {
  const w = img.width;
  let by0 = Infinity, by1 = -1;
  for (let y = area.y0; y < area.y1; y++) for (let x = area.x0; x < area.x1; x++) if (blob[y * w + x] >= 0.5) { by0 = Math.min(by0, y); by1 = Math.max(by1, y); }
  if (by1 < 0) return new Float32Array(blob.length);
  const low = Math.round(by0 + (by1 - by0) * 0.4);
  const free = (p: number) => blob[p] < 0.5 && surface[p] >= 0.5 && !(others && others[p] >= 0.5);
  const taken = growByColours(img, free, (p) => blob[p] >= 0.5, area, low, plate);
  // floor is seen through a piece between its legs or under it, never as a band across its whole width above the
  // rim of its outline: such a band is the piece's own lower part in the floor's colours (a wooden bookcase on a
  // wooden floor), so it stays with the piece; only the outline's rim (BAND_RIM rows) still goes
  const share = (y: number) => { let n = 0, k = 0; for (let x = area.x0; x < area.x1; x++) { const p = y * w + x; if (blob[p] >= 0.5) { n++; if (taken[p]) k++; } } return n ? k / n : 0; };
  let top = by1 + 1;
  while (top - 1 >= low && share(top - 1) >= 0.9) top--;
  if (by1 + 1 - top > BAND_RIM + 2 && share(top - 1) < 0.5) {
    for (let y = top; y <= by1 - BAND_RIM; y++) for (let x = area.x0; x < area.x1; x++) taken[y * w + x] = 0;
  }
  return taken;
}
const BAND_RIM = 2, WALL_OFF_MIN = 12, WALL_OFF_MAX = 30;

/**
 * What must not be drawn with a piece: the wall, and (for anything but a floor or rug itself) floor or rugs seen
 * inside its outline. A pixel only counts as wall where the empty room shows the same there (brightness-matched
 * per colour channel from wall away from every piece): a cushion or a seat in the wall's colour differs from the
 * bare wall behind it, so it stays with its piece instead of getting the new paint. Shared by runner.ts and the
 * layer quality benchmark (quality/), so the benchmark measures the app's own code. Returns 0/1 per pixel.
 */
export function notPieceMask(img: Rgba, plate: Rgba, blob: Float32Array, area: PxBox, wall: Float32Array, o: { flat?: boolean; surface: Float32Array; standingOthers?: Float32Array; anyPiece?: Uint8Array }): Float32Array {
  const flat = o.flat ? new Float32Array(blob.length) : flatIntrusion(img, blob, o.surface, o.standingOthers, area, plate);
  const sum = [0, 0, 0, 0, 0, 0];
  for (let p = 0; p < wall.length; p += 3) {
    if (wall[p] < 0.5 || o.anyPiece?.[p]) continue;
    const i = p * 4;
    for (let c = 0; c < 3; c++) { sum[c] += img.data[i + c]; sum[c + 3] += plate.data[i + c]; }
  }
  const gain = [0, 1, 2].map((c) => (sum[c + 3] > 0 ? Math.min(1.4, Math.max(0.7, sum[c] / sum[c + 3])) : 1));
  const off = (p: number) => { const i = p * 4; let dd = 0; for (let c = 0; c < 3; c++) dd = Math.max(dd, Math.abs(img.data[i + c] - plate.data[i + c] * gain[c])); return dd; };
  // as close to the empty room as the bare wall away from every piece is (its 95th percentile, 1.5×, 12–30): the
  // empty room matches some photos closely, and then a piece's top in a colour near the wall's isn't the wall
  const seen: number[] = [];
  for (let p = 0; p < wall.length; p += 3) if (wall[p] >= 0.5 && !o.anyPiece?.[p]) seen.push(off(p));
  seen.sort((a, b) => a - b);
  const T = seen.length >= 50 ? Math.min(WALL_OFF_MAX, Math.max(WALL_OFF_MIN, 1.5 * seen[Math.floor(seen.length * 0.95)])) : WALL_OFF_MAX;
  const out = new Float32Array(wall.length);
  for (let p = 0; p < out.length; p++) {
    if (flat[p]) { out[p] = 1; continue; }
    if (wall[p] < 0.5) continue;
    if (off(p) <= T) out[p] = 1;
  }
  return baseShadowWall(img, plate, blob, area, wall, out);
}

/**
 * The wall in a piece's contact shadow, seen beside its feet, between its legs or under a raised bottom shelf (an
 * etagère, a TV unit, a desk): darker than the empty room there, so `off` above doesn't count it as wall, and with
 * multiply + lighten it would be drawn with the piece as a dark band of old wall. Taken out where `wall` has it and
 * the photo is the empty room evenly darkened (same colour, scaled), in the outline's lower 40% only, grown from
 * the wall already taken out, from the wall outside the outline, or from the picture's bottom edge (where the wall
 * runs on out of the frame), so it is always joined to the bare wall. A piece whose own pixels (not wall) look like
 * the room darkened (a grey cabinet on a grey wall: over a quarter of them) keeps every such pixel, as in `peelEdge`.
 */
function baseShadowWall(img: Rgba, plate: Rgba, blob: Float32Array, area: PxBox, wall: Float32Array, out: Float32Array): Float32Array {
  const w = img.width;
  let by0 = Infinity, by1 = -1, all = 0, like = 0;
  for (let y = area.y0; y < area.y1; y++) for (let x = area.x0; x < area.x1; x++) {
    const p = y * w + x;
    if (blob[p] < 0.5) continue;
    by0 = Math.min(by0, y); by1 = Math.max(by1, y);
    if (out[p] || wall[p] >= 0.5) continue;
    all++;
    if (shaded(img, plate, p) <= 2 * SHADED_ROOM) like++;
  }
  if (by1 < 0 || like > 0.25 * all) return out;
  const low = Math.round(by0 + (by1 - by0) * 0.6);
  const can = (p: number) => blob[p] >= 0.5 && !out[p] && wall[p] >= 0.5 && shaded(img, plate, p) <= SHADED_ROOM;
  const res = new Float32Array(out), stack: number[] = [];
  for (let y = Math.max(area.y0, low); y < area.y1; y++) for (let x = area.x0; x < area.x1; x++) {
    const p = y * w + x;
    // on the picture's bottom edge the wall runs on out of the frame: joined to the bare wall there
    if (y === img.height - 1 && can(p)) { res[p] = 1; stack.push(p); continue; }
    if (!(out[p] || (blob[p] < 0.5 && wall[p] >= 0.5))) continue;
    for (const q of [x > area.x0 ? p - 1 : -1, x < area.x1 - 1 ? p + 1 : -1, y > low ? p - w : -1, y < area.y1 - 1 ? p + w : -1]) if (q >= 0 && !res[q] && can(q)) { res[q] = 1; stack.push(q); }
  }
  while (stack.length) {
    const p = stack.pop()!, x = p % w, y = (p - x) / w;
    for (const q of [x > area.x0 ? p - 1 : -1, x < area.x1 - 1 ? p + 1 : -1, y > low ? p - w : -1, y < area.y1 - 1 ? p + w : -1]) if (q >= 0 && !res[q] && can(q)) { res[q] = 1; stack.push(q); }
  }
  return res;
}

/**
 * Any layer in Generator PRO's own format: the item carved out hard on opaque black, full picture size (drawn
 * with lighten), and its shadow image: black where the item is, white everywhere else (drawn with multiply
 * first, so whatever was under the item goes black and the item shows exactly as it is, darker or lighter).
 * `alpha` (0–1): where the item is; a pixel counts from half on, so the edge is hard.
 */
export function onBlack(img: Rgba, alpha: Float32Array): { colour: Rgba; shadow: Rgba } {
  const { width: w, height: h } = img;
  const colour: Rgba = { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
  const shadow: Rgba = { data: new Uint8ClampedArray(w * h * 4).fill(255), width: w, height: h };
  for (let p = 0, i = 0; p < w * h; p++, i += 4) {
    colour.data[i + 3] = 255;
    if (alpha[p] < 0.5) continue;
    colour.data[i] = img.data[i]; colour.data[i + 1] = img.data[i + 1]; colour.data[i + 2] = img.data[i + 2];
    shadow.data[i] = shadow.data[i + 1] = shadow.data[i + 2] = 0;
  }
  return { colour, shadow };
}

/** A see-through layer (RGBA, its own alpha) in Generator PRO's format: see onBlack. */
export function layerOnBlack(layer: Rgba): { colour: Rgba; shadow: Rgba } {
  const a = new Float32Array(layer.width * layer.height);
  for (let p = 0; p < a.length; p++) a[p] = layer.data[p * 4 + 3] / 255;
  return onBlack(layer, a);
}

/** The picture with `mask` (0–1, from half on) painted black: the empty room without its floor, which is a layer. */
export function blackOut(img: Rgba, mask: Float32Array): Rgba {
  const out: Rgba = { data: new Uint8ClampedArray(img.data), width: img.width, height: img.height };
  for (let p = 0, i = 0; p < mask.length; p++, i += 4) if (mask[p] >= 0.5) { out.data[i] = out.data[i + 1] = out.data[i + 2] = 0; }
  return out;
}

/**
 * What a masked edit added to a picture (a piece put into the empty room): pixels inside `region` (0–1) where
 * `after` is unlike `before` at that spot and at every spot `reach` pixels round it (so the AI redrawing the
 * floor's grain a pixel off doesn't count), and isn't just `before` evenly darkened (that is the new piece's
 * shadow, which proPiece finds itself). How unlike is "unlike" follows the edit itself: the region's outer rim
 * (within `reach` of its border) is the room the edit redrew round the piece, so its differences are the edit's
 * own noise; the threshold is twice their 90th percentile, between 12 and `threshold`. A clean edit then keeps a
 * piece whose colour is near the floor's (a pink table on oak), a noisy one stays at `threshold`.
 * Returns 0/1 per pixel: hand it to proPiece as the piece's outline.
 */
export function addedByEdit(before: Rgba, after: Rgba, region: Float32Array, area: PxBox, threshold = 26, reach = 2): Float32Array {
  const { width: w, height: h } = before;
  const a = after.data, b = before.data;
  const out = new Float32Array(w * h), near = new Float32Array(w * h).fill(-1);
  const rim: number[] = [];
  for (let y = area.y0; y < area.y1; y++) for (let x = area.x0; x < area.x1; x++) {
    const p = y * w + x;
    if (region[p] < 0.5) continue;
    const i = p * 4;
    let n = Infinity, edge = false;
    for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      if (region[yy * w + xx] < 0.5) edge = true;
      const j = (yy * w + xx) * 4;
      n = Math.min(n, Math.max(Math.abs(a[i] - b[j]), Math.abs(a[i + 1] - b[j + 1]), Math.abs(a[i + 2] - b[j + 2])));
    }
    near[p] = n;
    // the rim's noise, leaving out its shadow (the room darkened: not noise, proPiece's cast shadow)
    if (edge && lum(after, i) >= 0.95 * lum(before, i)) rim.push(n);
  }
  rim.sort((u, v) => u - v);
  const limit = rim.length >= 20 ? Math.max(16, Math.min(threshold, 2 * rim[Math.floor(rim.length * 0.9)])) : threshold;
  // the room in the new piece's shadow: `before` evenly darkened. A piece a shade darker than the floor in a
  // similar colour (a walnut bookcase on oak) passes that test pixel by pixel, but a shadow keeps the floor's hue:
  // where such pixels together lean one way off the darkened floor (their mean leftover beyond the edit's noise
  // can explain), they are the piece
  const shade = new Uint8Array(w * h), lean = new Float32Array(w * h * 3);
  for (let y = area.y0; y < area.y1; y++) for (let x = area.x0; x < area.x1; x++) {
    const p = y * w + x;
    if (near[p] < 0 || near[p] <= limit) continue;
    if (shaded(after, before, p, DEEP_SHADOW) <= 2 * SHADED_ROOM) {
      shade[p] = 1;
      const i = p * 4, k = (a[i] * b[i] + a[i + 1] * b[i + 1] + a[i + 2] * b[i + 2]) / (b[i] * b[i] + b[i + 1] * b[i + 1] + b[i + 2] * b[i + 2]);
      for (let c = 0; c < 3; c++) lean[p * 3 + c] = a[i + c] - k * b[i + c];
      continue;
    }
    out[p] = 1;
  }
  // a cast shadow is soft: a line up to 3 px wide, much darker than the room on both sides of it, is a thin dark part
  // (a shelf's posts and boards, a chair's legs), whatever its hue
  thinDarkParts(after, before, out, shade, area);
  const R = 3;
  for (let y = area.y0; y < area.y1; y++) for (let x = area.x0; x < area.x1; x++) {
    const p = y * w + x;
    if (!shade[p] || out[p]) continue;
    const sum = [0, 0, 0];
    let n = 0;
    for (let yy = Math.max(area.y0, y - R); yy < Math.min(area.y1, y + R + 1); yy++) for (let xx = Math.max(area.x0, x - R); xx < Math.min(area.x1, x + R + 1); xx++) {
      const q = yy * w + xx;
      if (!shade[q]) continue;
      n++;
      for (let c = 0; c < 3; c++) sum[c] += lean[q * 3 + c];
    }
    if (n >= 12 && Math.max(...sum.map((v) => Math.abs(v / n))) > HUE_LEAN) out[p] = 1;
  }
  // `reach` hides a strip of the piece lying right next to something of its colour in `before` (a chair's top just
  // under a desk's edge in the desk's green): grow what was found into pixels that look like the piece beside
  // them and unlike the room at that very spot, as far as `reach` can hide (2 × reach + 1 px)
  const diff = (i: number, j: number, u: Uint8ClampedArray, v: Uint8ClampedArray) => Math.max(Math.abs(u[i] - v[j]), Math.abs(u[i + 1] - v[j + 1]), Math.abs(u[i + 2] - v[j + 2]));
  let front: number[] = [];
  for (let y = area.y0; y < area.y1; y++) for (let x = area.x0; x < area.x1; x++) if (out[y * w + x]) front.push(y * w + x);
  for (let step = 0; step < 2 * reach + 1 && front.length; step++) {
    const next: number[] = [];
    for (const p of front) {
      const x = p % w, y = (p - x) / w;
      for (const q of [x > area.x0 ? p - 1 : -1, x < area.x1 - 1 ? p + 1 : -1, y > area.y0 ? p - w : -1, y < area.y1 - 1 ? p + w : -1]) {
        if (q < 0 || out[q] || near[q] < 0 || shade[q]) continue;
        if (diff(q * 4, q * 4, a, b) <= limit || diff(q * 4, p * 4, a, a) > limit) continue;
        if (shaded(after, before, q, DEEP_SHADOW) <= 2 * SHADED_ROOM) continue;
        out[q] = 1; next.push(q);
      }
    }
    front = next;
  }
  return out;
}
const HUE_LEAN = 6;
/** A thin line at most this bright against the room, with this much more light on both sides, is no shadow. */
const THIN_DARK = 0.65, THIN_STEP = 0.25;

/**
 * Thin dark parts of a piece among what looks like its shadow (`shade`), added to what was found of it (`out`): lines
 * up to 3 px wide with the lit room (not another part of the piece: between those a sliver of shaded floor is dark
 * too) on both sides. Upright lines first; a level one only where it runs into the piece at both ends, as a shelf's
 * board does between its posts: the contact shadow under a cabinet's foot is a thin dark line too, but it ends on the
 * open floor.
 */
function thinDarkParts(after: Rgba, before: Rgba, out: Float32Array, shade: Uint8Array, area: PxBox) {
  const w = after.width, dark = (p: number) => lum(after, p * 4) / Math.max(1, lum(before, p * 4));
  const line = (found: Float32Array, x: number, y: number, dx: number, dy: number) => {
    const k = dark(y * w + x);
    if (k > THIN_DARK) return false;
    const lit = (s: number) => {
      for (let t = 1; t <= 3; t++) {
        const xx = x + dx * t * s, yy = y + dy * t * s, q = yy * w + xx;
        if (xx < area.x0 || xx >= area.x1 || yy < area.y0 || yy >= area.y1 || found[q]) return 0;
        if (dark(q) >= k + THIN_STEP) return t;
      }
      return 0;
    };
    const u = lit(1), v = u && lit(-1);
    return !!u && !!v && u + v <= 4;
  };
  for (const level of [false, true]) {
    const found = Float32Array.from(out);
    for (let y = area.y0; y < area.y1; y++) for (let x = area.x0; x < area.x1; x++) {
      const p = y * w + x;
      if (!shade[p] || found[p] || !line(found, x, y, level ? 0 : 1, level ? 1 : 0)) continue;
      if (level) {
        // the piece at that end, or a post crossing it (found above or below: beside it the board itself is dark)
        const piece = (q: number) => !!found[q] || (y > area.y0 && !!found[q - w]) || (y < area.y1 - 1 && !!found[q + w]);
        const meets = (s: number) => { for (let q = x; q >= area.x0 && q < area.x1; q += s) { if (piece(y * w + q)) return true; if (!shade[y * w + q]) return false; } return false; };
        if (!meets(-1) || !meets(1)) continue;
      }
      out[p] = 1;
    }
  }
}

/** `before` with `after` copied in where `region` (0–1) is set: one more piece in the picture, the rest untouched. */
export function pasteRegion(before: Rgba, after: Rgba, region: Float32Array): Rgba {
  const out: Rgba = { data: new Uint8ClampedArray(before.data), width: before.width, height: before.height };
  for (let p = 0, i = 0; p < region.length; p++, i += 4) if (region[p] >= 0.5) { out.data[i] = after.data[i]; out.data[i + 1] = after.data[i + 1]; out.data[i + 2] = after.data[i + 2]; }
  return out;
}
