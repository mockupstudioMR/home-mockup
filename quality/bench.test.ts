/**
 * Runs the layer quality benchmark (`npm run quality`) and saves it:
 *   quality/results/latest.json      every room and wall, every metric
 *   quality/results/latest.md        the same as a table, worst walls first
 *   quality/results/images/*.png     per wall: truth | rebuilt from the layers | problems (red wrong, yellow missing)
 *   quality/results/images/built/    the same for the "built" method (on trial): the layers built up from the empty
 *                                    room one piece at a time; scored separately, its own baseline (`built`)
 *   quality/results/images/library/  the same for the "library" method (the default for walls, and picked shop
 *                                    products): ready-made pieces placed by their outline box; own baseline (`library`)
 *   quality/results/images/realistic/ the library method under real conditions (twice the size, the room lit by its
 *                                    own sun, pieces as the AI makes them: studio light, colour drift, rough edge,
 *                                    shadow pool); the headline score since 13 Dec 2026; own baseline (`realistic`)
 *   quality/history.jsonl            one line per recorded run (QUALITY_RECORD=1): date, commit, score, metrics
 *   quality/baseline.json            the best score so far; written only with QUALITY_UPDATE_BASELINE=1
 * Fails when the score falls below the baseline (more than 0.3 points), or a wall drops more than 2 points:
 * a change that makes layers worse must not ship.
 */
import { afterEach, expect, it } from "vitest";
import { execSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { CASES } from "./cases";
import { WEIGHTS, runBench, type BenchMethod, type Metrics } from "./layerBench";
import { encodePng } from "./png";

const DIR = "quality/results";
const f1 = (n: number) => n.toFixed(1);

// one test per method, so the test runner's worker isn't blocked for minutes at a stretch (it times out talking to
// its parent then, and the run exits with an error although the benchmark passed)
type Run = ReturnType<typeof runBench>;
// and a real pause after each (a timer, not just a resolved promise), so the worker answers its parent in between
afterEach(() => new Promise<void>((done) => setTimeout(done, 20)));
const parts: Record<BenchMethod, Run[]> = { "taken-apart": [], built: [], library: [], realistic: [] };
for (const method of ["taken-apart", "built", "library", "realistic"] as BenchMethod[]) for (const c of CASES) it(`measures ${c.name} (${method})`, () => { parts[method].push(runBench([c], true, method)); });
/** The rooms' runs together, as one runBench over every room would give them (the mean over all walls). */
const merged = (rs: Run[]): Run => {
  const walls = rs.flatMap((x) => x.walls), keys = Object.keys(WEIGHTS) as (keyof Metrics)[];
  const mean = (f: (w: (typeof walls)[number]) => number) => walls.reduce((t, w) => t + f(w), 0) / Math.max(1, walls.length);
  return { score: mean((w) => w.score), metrics: Object.fromEntries(keys.map((k) => [k, mean((w) => w.metrics[k])])) as Metrics, walls };
};

it("layer quality does not get worse", () => {
  const r = merged(parts["taken-apart"]), b = merged(parts.built), l = merged(parts.library), x = merged(parts.realistic);
  rmSync(`${DIR}/images`, { recursive: true, force: true });
  mkdirSync(`${DIR}/images/built`, { recursive: true });
  mkdirSync(`${DIR}/images/library`, { recursive: true });
  mkdirSync(`${DIR}/images/realistic`, { recursive: true });
  for (const w of x.walls) writeFileSync(`${DIR}/images/realistic/${w.room}-${w.wall}.png`, encodePng(w.image!));
  for (const w of r.walls) writeFileSync(`${DIR}/images/${w.room}-${w.wall}.png`, encodePng(w.image!));
  for (const w of b.walls) writeFileSync(`${DIR}/images/built/${w.room}-${w.wall}.png`, encodePng(w.image!));
  for (const w of l.walls) writeFileSync(`${DIR}/images/library/${w.room}-${w.wall}.png`, encodePng(w.image!));
  const walls = r.walls.map(({ image: _image, ...w }) => w), bWalls = b.walls.map(({ image: _image, ...w }) => w), lWalls = l.walls.map(({ image: _image, ...w }) => w), xWalls = x.walls.map(({ image: _image, ...w }) => w);
  const commit = (() => { try { return execSync("git rev-parse --short HEAD").toString().trim(); } catch { return ""; } })();
  const date = new Date().toISOString().slice(0, 10);
  writeFileSync(`${DIR}/latest.json`, JSON.stringify({ date, commit, score: r.score, metrics: r.metrics, walls, built: { score: b.score, metrics: b.metrics, walls: bWalls }, library: { score: l.score, metrics: l.metrics, walls: lWalls }, realistic: { score: x.score, metrics: x.metrics, walls: xWalls } }, (k, v) => (k === "placement" ? undefined : v), 1) + "\n");

  const keys = Object.keys(WEIGHTS) as (keyof Metrics)[];
  const table = (ws: typeof walls) => [
    `| Room · wall | Score | Layers | ${keys.join(" | ")} | Most wrong pixels |`, `|---|---|---|${keys.map(() => "---").join("|")}|---|`,
    ...[...ws].sort((a, c) => a.score - c.score).map((w) => `| ${w.room} · ${w.wall} | ${f1(w.score)} | ${w.pieces} | ${keys.map((k) => f1(w.metrics[k])).join(" | ")} | ${w.worst.join(", ")} |`),
  ];
  const refused = xWalls.map((w) => ({ w, bad: (w.placement ?? []).filter((q) => q.check.faults.length) })).filter((q) => q.bad.length);
  const md = [
    `# Layer quality — ${date} (${commit})`, "",
    `**Realistic score ${f1(x.score)} / 100** (the library method, the default for walls, under real conditions; see below). Cut-out method: **${f1(r.score)} / 100** over ${walls.length} walls (100 = perfect). Lower is better for every metric (%).`, "",
    `| Metric | All walls |`, `|---|---|`, ...keys.map((k) => `| ${k} | ${f1(r.metrics[k])} |`), "",
    `## Walls, worst first`, "", ...table(walls),
    "", "Pictures: `quality/results/images/<room>-<wall>.png` — truth | rebuilt from the layers | problems (red: shows the wrong piece or the room; yellow: a piece's own pixels missing).", "",
    `## The "built" method (on trial): **${f1(b.score)} / 100**`, "",
    "The layers built up from the empty room one piece at a time (runner.ts `buildUp`): each piece's layer is what its edit added. Scored on its own, with its own baseline.", "",
    `| Metric | All walls |`, `|---|---|`, ...keys.map((k) => `| ${k} | ${f1(b.metrics[k])} |`), "", ...table(bWalls),
    "", "Pictures: `quality/results/images/built/<room>-<wall>.png`.", "",
    `## The "library" method (the default for walls, and how picked shop products show): **${f1(l.score)} / 100**`, "",
    "Every piece a ready-made piece (runner.ts `fromTheLibrary`): the library's sample piece of its kind at its typical size, or for a picked shop product a sketch at its real size, stretched to the piece's outline box at the library camera and lined up with its whole 3D outline (`placePiece`), kept off the pieces in front of it (`keepOffOthers`), its shadow drawn from its outline (`castShadow`). Ideal pieces (the AI's own drift isn't measured), never recoloured. Scored on its own, with its own baseline.", "",
    `| Metric | All walls |`, `|---|---|`, ...keys.map((k) => `| ${k} | ${f1(l.metrics[k])} |`), "", ...table(lWalls),
    "", "Pictures: `quality/results/images/library/<room>-<wall>.png`.", "",
    `## Realistic (the library method under real conditions): **${f1(x.score)} / 100**`, "",
    "The library method at twice the size, the room lit by the 3D room's own daylight (its sun through the first window) instead of one fixed light, and every ready-made piece as the AI makes it: lit by the library's studio light (upper left), its colour a little off, a rough edge, a shadow pool left under it. What the ideal benchmark can't see: light that doesn't match the room, edges, leftover shadow. Scored on its own, with its own baseline.", "",
    `| Metric | All walls |`, `|---|---|`, ...keys.map((k) => `| ${k} | ${f1(x.metrics[k])} |`), "", ...table(xWalls),
    "", "Pictures: `quality/results/images/realistic/<room>-<wall>.png`.", "",
    `## Walls the app wouldn't show: **${refused.length} of ${xWalls.length}**`, "",
    "The placement check every library wall gets before it is shown (placementCheck.ts), on the realistic walls. A yes or no beside the score: one piece that doesn't sit right stops its wall, however high the average.", "",
    ...(refused.length ? refused.map(({ w, bad }) => `- ${w.room} · ${w.wall} (score ${f1(w.score)}): ${bad.map((q) => `${q.name.replace(":", " ")}: ${q.check.faults.map((f) => f.reason).join(", ")}`).join("; ")}`) : ["None."]), "",
  ].join("\n");
  writeFileSync(`${DIR}/latest.md`, md);
  if (process.env.QUALITY_RECORD) appendFileSync("quality/history.jsonl", JSON.stringify({ date, commit, score: +r.score.toFixed(2), metrics: Object.fromEntries(keys.map((k) => [k, +r.metrics[k].toFixed(2)])), built: { score: +b.score.toFixed(2), metrics: Object.fromEntries(keys.map((k) => [k, +b.metrics[k].toFixed(2)])) }, library: { score: +l.score.toFixed(2), metrics: Object.fromEntries(keys.map((k) => [k, +l.metrics[k].toFixed(2)])) }, realistic: { score: +x.score.toFixed(2), metrics: Object.fromEntries(keys.map((k) => [k, +x.metrics[k].toFixed(2)])) } }) + "\n");

  const base = existsSync("quality/baseline.json") ? JSON.parse(readFileSync("quality/baseline.json", "utf8")) : null;
  const perWall = (ws: typeof walls) => Object.fromEntries(ws.map((w) => [`${w.room}-${w.wall}`, +w.score.toFixed(2)]));
  // compared as stored (rounded to 2 places): an unchanged score must not block moving the baseline
  const r2 = (n: number) => +n.toFixed(2);
  if (process.env.QUALITY_UPDATE_BASELINE && (!base || (r2(r.score) >= base.score && (!base.built || r2(b.score) >= base.built.score) && (!base.library || r2(l.score) >= base.library.score) && (!base.realistic || r2(x.score) >= base.realistic.score)))) {
    writeFileSync("quality/baseline.json", JSON.stringify({ date, commit, score: r2(r.score), walls: perWall(walls), built: { score: r2(b.score), walls: perWall(bWalls) }, library: { score: r2(l.score), walls: perWall(lWalls) }, realistic: { score: r2(x.score), walls: perWall(xWalls) } }, null, 1) + "\n");
  }
  console.log(`layer quality ${f1(r.score)}${base ? ` (baseline ${f1(base.score)})` : ""}, built ${f1(b.score)}${base?.built ? ` (baseline ${f1(base.built.score)})` : ""}, library ${f1(l.score)}${base?.library ? ` (baseline ${f1(base.library.score)})` : ""}, realistic ${f1(x.score)}${base?.realistic ? ` (baseline ${f1(base.realistic.score)})` : ""}`);
  if (!base) return;
  const gate = (score: number, ws: typeof walls, was: { score: number; walls?: Record<string, number> }, what: string) => {
    expect(score, `${what}: overall layer quality fell below the baseline`).toBeGreaterThanOrEqual(was.score - 0.3);
    for (const w of ws) {
      const before = was.walls?.[`${w.room}-${w.wall}`];
      if (before !== undefined) expect(w.score, `${what}: ${w.room} wall ${w.wall} got worse`).toBeGreaterThanOrEqual(before - 2);
    }
  };
  gate(r.score, walls, base, "taken apart");
  if (base.built) gate(b.score, bWalls, base.built, "built");
  if (base.library) gate(l.score, lWalls, base.library, "library");
  if (base.realistic) gate(x.score, xWalls, base.realistic, "realistic");
});
