/**
 * Runs the layer quality benchmark (`npm run quality`) and saves it:
 *   quality/results/latest.json      every room and wall, every metric
 *   quality/results/latest.md        the same as a table, worst walls first
 *   quality/results/images/*.png     per wall: truth | rebuilt from the layers | problems (red wrong, yellow missing)
 *   quality/history.jsonl            one line per recorded run (QUALITY_RECORD=1): date, commit, score, metrics
 *   quality/baseline.json            the best score so far; written only with QUALITY_UPDATE_BASELINE=1
 * Fails when the score falls below the baseline (more than 0.3 points), or a wall drops more than 2 points:
 * a change that makes layers worse must not ship.
 */
import { expect, it } from "vitest";
import { execSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { CASES } from "./cases";
import { WEIGHTS, runBench, type Metrics } from "./layerBench";
import { encodePng } from "./png";

const DIR = "quality/results";
const f1 = (n: number) => n.toFixed(1);

it("layer quality does not get worse", () => {
  const r = runBench(CASES, true);
  rmSync(`${DIR}/images`, { recursive: true, force: true });
  mkdirSync(`${DIR}/images`, { recursive: true });
  for (const w of r.walls) writeFileSync(`${DIR}/images/${w.room}-${w.wall}.png`, encodePng(w.image!));
  const walls = r.walls.map(({ image: _image, ...w }) => w);
  const commit = (() => { try { return execSync("git rev-parse --short HEAD").toString().trim(); } catch { return ""; } })();
  const date = new Date().toISOString().slice(0, 10);
  writeFileSync(`${DIR}/latest.json`, JSON.stringify({ date, commit, score: r.score, metrics: r.metrics, walls }, null, 1) + "\n");

  const keys = Object.keys(WEIGHTS) as (keyof Metrics)[];
  const md = [
    `# Layer quality — ${date} (${commit})`, "",
    `**Score ${f1(r.score)} / 100** over ${walls.length} walls (100 = perfect). Lower is better for every metric (%).`, "",
    `| Metric | All walls |`, `|---|---|`, ...keys.map((k) => `| ${k} | ${f1(r.metrics[k])} |`), "",
    `## Walls, worst first`, "",
    `| Room · wall | Score | Layers | ${keys.join(" | ")} | Most wrong pixels |`, `|---|---|---|${keys.map(() => "---").join("|")}|---|`,
    ...[...walls].sort((a, b) => a.score - b.score).map((w) => `| ${w.room} · ${w.wall} | ${f1(w.score)} | ${w.pieces} | ${keys.map((k) => f1(w.metrics[k])).join(" | ")} | ${w.worst.join(", ")} |`),
    "", "Pictures: `quality/results/images/<room>-<wall>.png` — truth | rebuilt from the layers | problems (red: shows the wrong piece or the room; yellow: a piece's own pixels missing).", "",
  ].join("\n");
  writeFileSync(`${DIR}/latest.md`, md);
  if (process.env.QUALITY_RECORD) appendFileSync("quality/history.jsonl", JSON.stringify({ date, commit, score: +r.score.toFixed(2), metrics: Object.fromEntries(keys.map((k) => [k, +r.metrics[k].toFixed(2)])) }) + "\n");

  const base = existsSync("quality/baseline.json") ? JSON.parse(readFileSync("quality/baseline.json", "utf8")) : null;
  if (process.env.QUALITY_UPDATE_BASELINE && (!base || r.score >= base.score)) {
    writeFileSync("quality/baseline.json", JSON.stringify({ date, commit, score: +r.score.toFixed(2), walls: Object.fromEntries(walls.map((w) => [`${w.room}-${w.wall}`, +w.score.toFixed(2)])) }, null, 1) + "\n");
  }
  console.log(`layer quality ${f1(r.score)}${base ? ` (baseline ${f1(base.score)})` : ""}`);
  if (!base) return;
  expect(r.score, "overall layer quality fell below the baseline").toBeGreaterThanOrEqual(base.score - 0.3);
  for (const w of walls) {
    const was = base.walls?.[`${w.room}-${w.wall}`];
    if (was !== undefined) expect(w.score, `${w.room} wall ${w.wall} got worse`).toBeGreaterThanOrEqual(was - 2);
  }
});
