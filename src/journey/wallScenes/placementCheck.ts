/**
 * The check every piece of a library wall passes before the wall is shown. An approved piece is right on its own; placing
 * it can still spoil it. Yes or no with a reason, per piece: one fault stops the wall (runner.ts), whatever the rest is like.
 *
 *   floor     its feet are on its floor line: not floating, not sunk
 *   wall      it stands in the room, in front of the wall's foot: not sunk into the wall
 *   place     it fills the place planned for it (pieces behind it are cut out there, so a gap shows the floor through them)
 *   stretch   its picture isn't pulled out of its own proportions
 *   shadow    there is a contact shadow where it touches the floor
 */
import type { PxBox, Rgba } from "./layers";

export type PlacementId = "floor" | "wall" | "place" | "stretch" | "shadow";
export type PlacementFault = { check: PlacementId; reason: string };
export type Placement = {
  /** Where the piece is drawn, before the pieces in front of it are taken out (pieceLayer's `placed`). */
  placed: ArrayLike<number>;
  shadow: Rgba;
  /** What of it still shows once the pieces in front are taken out: a foot behind a table has no shadow to show. */
  visible: ArrayLike<number>;
  /** The place planned for it, and its whole outline there (Guide.alone). */
  target: PxBox; outline?: ArrayLike<number>;
  /** The piece's own box in its picture (coreBox). */
  src: PxBox;
  W: number; H: number;
  /** The row where the wall meets the floor. */
  floorTop: number;
  /** A rug: lies on the floor, casts no contact shadow. */
  flat?: boolean;
};
/**
 * Set on the benchmark's 22 walls (22 Dec 2026). Pieces that sit right: at most 61% stretched, at least 86% of their place
 * filled (an olive tree's leaves), contact shadow at most 171. The faults seen there: a wardrobe stretched 185% and a
 * bookcase 320%, a round coffee table filling 68% of its place and a pouf 62%.
 */
export const PLACEMENT_LIMITS = { floor: 0.03, place: 0.8, stretch: 0.8, shadow: 225 } as const;

export function checkPlacement(q: Placement): { faults: PlacementFault[]; measured: { off?: number; place?: number; stretch?: number; shadow?: number } } {
  const { W, H, target, src, placed } = q, L = PLACEMENT_LIMITS, faults: PlacementFault[] = [], measured: ReturnType<typeof checkPlacement>["measured"] = {};
  let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (let p = 0; p < W * H; p++) if (placed[p] >= 0.5) { const x = p % W, y = (p - x) / W; if (x < x0) x0 = x; if (x >= x1) x1 = x + 1; if (y < y0) y0 = y; if (y >= y1) y1 = y + 1; }
  if (x1 <= x0) return { faults: [{ check: "place", reason: "nothing of it is drawn" }], measured };
  const tall = Math.max(1, target.y1 - target.y0);

  const off = target.y1 - y1;
  measured.off = off / tall;
  if (Math.abs(off) > Math.max(2, tall * L.floor)) faults.push({ check: "floor", reason: off > 0 ? "it floats above the floor" : "it sinks below its place on the floor" });
  if (y1 <= q.floorTop) faults.push({ check: "wall", reason: "it stands inside the wall" });

  if (q.outline) {
    // what of its planned outline it leaves open, 1 px of slack for the edge
    let n = 0, on = 0;
    for (let p = 0; p < W * H; p++) if (q.outline[p]) { n++; if (placed[p] >= 0.5 || placed[p - 1] >= 0.5 || placed[p + 1] >= 0.5 || placed[p - W] >= 0.5 || placed[p + W] >= 0.5) on++; }
    if (n >= 30) { measured.place = on / n; if (on / n < L.place) faults.push({ check: "place", reason: `it fills only ${Math.round((100 * on) / n)}% of its place, so the floor shows through what stands behind it` }); }
  }
  const kx = (x1 - x0) / Math.max(1, src.x1 - src.x0), ky = (y1 - y0) / Math.max(1, src.y1 - src.y0), stretch = Math.max(kx / ky, ky / kx) - 1;
  measured.stretch = stretch;
  // a rug is a flat pattern, laid to the room's size
  if (!q.flat && stretch > L.stretch) faults.push({ check: "stretch", reason: `it is stretched ${Math.round(stretch * 100)}% out of its own proportions` });

  if (!q.flat) {
    // just under each part that touches the floor: the darkest tenth there is the contact shadow
    const band = Math.max(2, Math.round((y1 - y0) * 0.03)), v: number[] = [];
    for (let x = x0; x < x1; x++) {
      let low = -1;
      for (let y = y1 - 1; y >= y1 - band && y >= 0; y--) if (placed[y * W + x] >= 0.5) { low = y; break; }
      if (low >= 0 && q.visible[low * W + x] >= 0.5) for (let y = low + 1; y <= Math.min(H - 1, low + band); y++) v.push(q.shadow.data[(y * W + x) * 4]);
    }
    if (v.length) { v.sort((a, b) => a - b); measured.shadow = v[Math.floor(v.length / 10)]; if (measured.shadow > L.shadow) faults.push({ check: "shadow", reason: "it has no shadow where it touches the floor" }); }
  }
  return { faults, measured };
}

/** Thrown when a wall's own pieces fail the check: the wall isn't shown. */
export class PlacementError extends Error {
  constructor(public list: { title: string; faults: PlacementFault[] }[]) {
    super(`This wall isn't shown yet, a piece doesn't sit right. ${list.map((x) => `${x.title}: ${x.faults.map((f) => f.reason).join(", ")}`).join("; ")}.`);
    this.name = "PlacementError";
  }
}
