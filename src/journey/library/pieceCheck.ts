/**
 * The checks a ready-made piece has to pass before an admin may approve it (Admin › Piece library). Walls are built only
 * from approved pieces, so a fault here shows on every wall that uses the piece. Each check is a yes or no with a reason:
 * no score, so one bad fault can't be averaged away by everything else being right.
 *
 *   empty      there is a piece in the picture
 *   frame      nothing is cut off by the picture's edge
 *   shape      it has its 3D sketch's outline: also how a wrong angle, side, size or position shows
 *   legs       it stands on the floor wherever its sketch does (no leg cut, no foot missing)
 *   leftovers  no old floor or shadow is left round it
 *   edges      its edge is sharp (no halo or haze)
 *
 * Pure functions on raw RGBA pixels. `sketch` is the piece's silhouette in the same square (reference.ts
 * referenceSilhouette); without one (a shop product, whose sketch size isn't stored) shape, legs and leftovers can't be
 * checked and are listed in `notChecked`, for the admin's own eye.
 */
import type { Rgba } from "../wallScenes/layers";
import { cleanPiece, matteToSketch } from "./compose";

export type CheckId = "empty" | "frame" | "shape" | "legs" | "leftovers" | "edges";
export type PieceFault = { check: CheckId; reason: string };
export type PieceReport = { ok: boolean; faults: PieceFault[]; notChecked: CheckId[]; measured: { covered?: number; outside?: number; feet?: number; leftover?: number; soft?: number } };
export type Sketch = { mask: ArrayLike<number>; width: number; height: number };

/**
 * The limits, as shares. Set on the 3D room's own 65 pieces with the AI's usual drift (all pass; quality/pieces.test.ts), not
 * yet on the real library: run "Check approved pieces" in the admin and adjust here if good pieces fail.
 * Only the outline is compared: on a tall flat piece (a wardrobe, a lamp) a wrong camera height barely changes it, so the
 * admin still has to look at the angle.
 */
export const PIECE_LIMITS = {
  /** How far the piece's outline may be off its sketch's before it counts as off (share of the piece's longer side). */
  slack: 0.03,
  /** The least of the sketch's outline the piece must fill, and the most of the piece that may lie outside it. */
  covered: 0.95, outside: 0.04,
  /** Leaves differ from picture to picture: a plant only has to stand in the same place at the same size. */
  plantCovered: 0.8, plantOutside: 0.15,
  /** The least of every foot that must be there. */
  foot: 0.5,
  /** The most that may be left under and beside the piece, against the piece's own size. */
  leftover: 0.01,
  /** See-through pixels per pixel of outline: about 1–2 for a clean edge at 512 px. */
  soft: 3,
} as const;

const box = (m: Uint8Array, w: number) => {
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1, n = 0;
  for (let p = 0; p < m.length; p++) if (m[p]) { const x = p % w, y = (p - x) / w; n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return n ? { x0, y0, x1: x1 + 1, y1: y1 + 1, n } : null;
};
/** Grown by r pixels, square: rows, then columns. */
function grow(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const pass = (src: Uint8Array, len: number, lines: number, at: (line: number, i: number) => number) => {
    const out = new Uint8Array(src.length);
    for (let l = 0; l < lines; l++) {
      let last = -Infinity;
      for (let i = 0; i < len; i++) { if (src[at(l, i)]) last = i; if (i - last <= r) out[at(l, i)] = 1; }
      last = Infinity;
      for (let i = len - 1; i >= 0; i--) { if (src[at(l, i)]) last = i; if (last - i <= r) out[at(l, i)] = 1; }
    }
    return out;
  };
  return pass(pass(m, w, h, (y, x) => y * w + x), h, w, (x, y) => y * w + x);
}
/** The parts of the mask that reach the floor: runs of columns in its lowest rows. */
function feetOf(m: Uint8Array, w: number, y0: number, y1: number): { x0: number; x1: number }[] {
  const out: { x0: number; x1: number }[] = [];
  let from = -1;
  for (let x = 0; x <= w; x++) {
    let on = false;
    if (x < w) for (let y = y0; y < y1 && !on; y++) on = !!m[y * w + x];
    if (on && from < 0) from = x;
    if (!on && from >= 0) { out.push({ x0: from, x1: x }); from = -1; }
  }
  return out;
}

/** Checks one ready-made piece, as the picture AI returned it. */
export function checkPiece(raw: Rgba, sketch: Sketch | null, category = ""): PieceReport {
  const { width: w, height: h } = raw, L = PIECE_LIMITS;
  const report: PieceReport = { ok: false, faults: [], notChecked: sketch ? [] : ["shape", "legs", "leftovers"], measured: {} };
  const fault = (check: CheckId, reason: string) => { report.faults.push({ check, reason }); };
  // cut out exactly as the walls cut it out, but never trimmed to the sketch's box: what lies outside is what is looked for
  const used = cleanPiece(sketch ? matteToSketch(raw, sketch) : raw);
  if (!used) { fault("empty", "There is no piece in the picture, or its background isn't see-through."); return report; }
  const solid = new Uint8Array(w * h);
  for (let p = 0; p < solid.length; p++) if (used.data[p * 4 + 3] >= 128) solid[p] = 1;
  const b = box(solid, w);
  if (!b) { fault("empty", "There is no piece in the picture."); return report; }
  if (b.x0 <= 0 || b.y0 <= 0 || b.x1 >= w || b.y1 >= h) fault("frame", "It touches the picture's edge, so part of it may be cut off.");

  // edges: how wide the see-through rim is, against the length of the outline
  let rim = 0, outline = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x, a = raw.data[p * 4 + 3];
    if (a > 12 && a < 243 && x >= b.x0 - 4 && x < b.x1 + 4 && y >= b.y0 - 4 && y < b.y1 + 4) rim++;
    if (solid[p] && ((x && !solid[p - 1]) || (x < w - 1 && !solid[p + 1]) || (y && !solid[p - w]) || (y < h - 1 && !solid[p + w]))) outline++;
  }
  // a soft shadow pool left under the piece is taken away before it reaches a wall: only what stays counts
  let kept = 0;
  for (let p = 0; p < w * h; p++) { const a = used.data[p * 4 + 3]; if (a > 12 && a < 243) kept++; }
  const soft = Math.min(rim, kept) / Math.max(1, outline);
  report.measured.soft = soft;
  if (soft > L.soft) fault("edges", "Its edge is hazy: it would show a halo on a coloured wall.");

  if (sketch) {
    const want = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (sketch.mask[Math.min(sketch.height - 1, Math.floor(((y + 0.5) / h) * sketch.height)) * sketch.width + Math.min(sketch.width - 1, Math.floor(((x + 0.5) / w) * sketch.width))]) want[y * w + x] = 1;
    const s = box(want, w);
    if (!s) report.notChecked = ["shape", "legs", "leftovers"];
    else {
      const long = Math.max(s.x1 - s.x0, s.y1 - s.y0), r = Math.max(2, Math.round(long * L.slack)), tall = s.y1 - s.y0;
      const wide = grow(solid, w, h, r), near = grow(want, w, h, r);
      const plant = category === "plant", foot = Math.max(2, Math.round(tall * 0.05));
      let covered = 0, outside = 0, under = 0;
      for (let p = 0; p < w * h; p++) {
        if (want[p] && wide[p]) covered++;
        if (!solid[p] || near[p]) continue;
        outside++;
        // beside or below its foot: what the AI leaves of a floor, not another shape of the piece
        if (Math.floor(p / w) >= s.y1 - foot * 2) under++;
      }
      covered /= s.n; outside /= b.n; under /= b.n;
      Object.assign(report.measured, { covered, outside, leftover: under });
      if (under > L.leftover) fault("leftovers", "Some floor or shadow is left round its feet.");
      const missing = covered < (plant ? L.plantCovered : L.covered), extra = outside - under > (plant ? L.plantOutside : L.outside);
      if (missing || extra) fault("shape", `It doesn't match its 3D sketch (${missing ? `only ${Math.round(covered * 100)}% of the sketch is filled` : `${Math.round((outside - under) * 100)}% lies outside it`}): its angle, side, size or shape is off.`);
      // every foot of the sketch is there: a cut leg is a sliver of the outline, so it needs its own check
      if (category !== "rug") {
        const feet = feetOf(want, w, s.y1 - foot, s.y1);
        const side = Math.max(2, Math.round(long * 0.02)), top = Math.max(0, s.y1 - foot);
        let least = 1;
        for (const f of feet) {
          let n = 0, on = 0;
          for (let y = top; y < s.y1; y++) {
            // a leg may stand a little to the side, never end above the floor
            let hit = false, there = false;
            for (let x = f.x0; x < f.x1; x++) if (want[y * w + x]) there = true;
            for (let x = Math.max(0, f.x0 - side); x < Math.min(w, f.x1 + side) && !hit; x++) hit = !!solid[y * w + x];
            if (there) { n++; if (hit) on++; }
          }
          if (n) least = Math.min(least, on / n);
        }
        report.measured.feet = least;
        if (least < L.foot) fault("legs", "A leg or foot is cut off or doesn't reach the floor.");
      }
    }
  }
  report.ok = !report.faults.length;
  return report;
}
