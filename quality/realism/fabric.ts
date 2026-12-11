/**
 * Before / after of the fabric recolour (11 Dec 2026): a light grey cushion like the library's pieces (soft folds, a
 * weave, deep seams), dyed plum and burnt orange as velvet, and sage as linen, by the old recolour (sRGB colour × a
 * stretched shade, copied from main before this change) and the new one (linear light, per fabric).
 * Run: npx vite-node quality/realism/fabric.ts → quality/realism/fabric-before-after.png (top: before, bottom: after)
 */
import { writeFileSync } from "node:fs";
import { recolour } from "@/journey/library/compose";
import type { Rgba } from "@/journey/wallScenes/layers";
import { encodePng } from "../png";

const S = 220;
const rnd = (x: number, y: number) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
// a seat cushion seen from the front: lit from the upper left, rounded, two folds, a piped seam, a fine weave
const cushion: Rgba = { data: new Uint8ClampedArray(S * S * 4), width: S, height: S };
const alpha = new Float32Array(S * S);
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  const u = (x - S / 2) / (S * 0.45), v = (y - S / 2) / (S * 0.42), r = u * u + v * v;
  const p = y * S + x, i = p * 4;
  cushion.data[i + 3] = 255;
  if (r > 1) continue;
  alpha[p] = 1;
  const round = Math.sqrt(1 - r), lit = 0.55 + 0.45 * Math.max(0, -0.5 * u - 0.55 * v + 0.67 * round);
  const fold = 1 - 0.22 * Math.exp(-(((x - S * 0.38) / 5) ** 2)) * (y > S * 0.3 ? 1 : 0) - 0.18 * Math.exp(-(((y - S * 0.62) / 4) ** 2));
  const seam = Math.abs(r - 0.82) < 0.02 ? 0.35 : 1;
  const weave = 1 + ((x + y) % 3 === 0 ? 0.05 : -0.02) + (rnd(x, y) - 0.5) * 0.06;
  const g = 205 * lit * fold * seam * weave;
  cushion.data.set([g, g, g * 0.98], i);
}
// "before": main's compose.ts of 10 Dec 2026 written to OLD (git show e560d9e:src/journey/library/compose.ts > /tmp/oldCompose.ts)
const old = await import(process.env.OLD ?? "/tmp/oldCompose.ts").catch(() => null);
const runs: [string, string][] = [["#4E1757", "velvet"], ["#A8461C", "velvet"], ["#8A9A7B", "linen"]];
const gap = 8, out: Rgba = { data: new Uint8ClampedArray((S * 3 + gap * 2) * (S * 2 + gap) * 4).fill(255), width: S * 3 + gap * 2, height: S * 2 + gap };
const put = (img: Rgba, ox: number, oy: number) => { for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const a = alpha[y * S + x]; const src = (y * S + x) * 4, dst = ((oy + y) * out.width + ox + x) * 4; for (let c = 0; c < 3; c++) out.data[dst + c] = a ? img.data[src + c] : 255; } };
runs.forEach(([hex, kind], k) => {
  if (old) put(old.recolour(cushion, alpha, hex), k * (S + gap), 0);
  put(recolour(cushion, alpha, hex, undefined, kind), k * (S + gap), S + gap);
});
writeFileSync("quality/realism/fabric-before-after.png", encodePng(out));
console.log("ok", !!old);
