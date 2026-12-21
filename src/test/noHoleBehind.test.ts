import { expect, it } from "vitest";
import { castShadow, keepOffOthers } from "@/journey/library/compose";

const W = 20, H = 20;
// a sofa over the whole picture; a table planned in its middle (x 5–15, y 8–18) but drawn lower (y 12–18): its photo's
// proportions don't fill its place
const alpha = new Float32Array(W * H).fill(1), within = new Uint8Array(W * H).fill(1);
const colour = { data: new Uint8ClampedArray(W * H * 4).fill(120), width: W, height: H };
const inTable = (p: number, top: number) => p % W >= 5 && p % W < 15 && Math.floor(p / W) >= top && Math.floor(p / W) < 18;
const ids = { data: Uint16Array.from(alpha, (_, p) => (inTable(p, 8) ? 2 : 1)), keys: ["sofa", "table"] };
const drawn = Uint8Array.from(alpha, (_, p) => (inTable(p, 12) ? 1 : 0));
const sofa = { alpha, colour, shadow: castShadow(alpha, W, H) };

it("a piece keeps its pixels where the piece in front is planned but not drawn: no hole in the sofa", () => {
  const kept = keepOffOthers(sofa, ids, "sofa", () => true, within, drawn);
  expect(kept.alpha[9 * W + 10]).toBe(1);
  expect(kept.shadow.data[(9 * W + 10) * 4]).toBe(0);
  expect(kept.alpha[14 * W + 10]).toBe(0); // under the table as drawn: the table's
  expect(keepOffOthers(sofa, ids, "sofa", () => true, within).alpha[9 * W + 10]).toBe(0); // without it, as before
});
