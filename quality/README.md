# Layer quality

A benchmark for the wall pictures' layers, and the rules for the daily **layer quality agent** that keeps
improving them.

## What it measures

`npm run quality` builds the benchmark rooms (`cases.ts`, real journey states) with the app's own 3D model,
ray-traces each wall at the app's own camera (angle and floor per layout box) to get the truth (which piece every
pixel shows, how far each piece is), makes a photo and an empty room from it, gives every piece a
segmentation-like outline, and runs the app's own layer code on it: `notPieceMask` (wall and floor taken out),
`proPiece` (shadow + colour layer, `cleanEdge`) and `composeWall` (drawing order). The layers are then drawn in a
new room colour and compared with the truth.

| Metric | What goes wrong |
|---|---|
| wrongOwner | pixels showing a different piece (or the room) than they should: order and cutting together |
| orderInversion | overlapping layers where the farther piece is drawn on top of the nearer one |
| overlapPieces | a layer carrying pixels of another piece (unnecessary overlap) |
| overlapRoom | a layer carrying the old wall or floor |
| missing | a piece's own pixels its layer lacks (trimmed legs, holes) |
| doubleCover | pixels claimed by two or more layers |
| shadowOnFront | a piece's shadow darkening a piece in front of it |
| compositeError | colour error of the rebuilt wall against the truth |

The **"built" method** (on trial in the app: runner.ts `buildUp`) is measured too, as its own score with its own
baseline: the empty room, then every piece added back to front by an "edit" limited to its silhouette (widened),
the room with the pieces so far ray-traced with AI-like noise in the edited region; each layer is what its edit
added (`addedByEdit` → `proPiece`). Pictures in `results/images/built/`. A kept change must not drop either score
(more than 0.3) or any wall of either (more than 2 points); it may raise either one by the +0.2 bar. The same
holds for the library score.

The **"library" method** (the default for walls, runner.ts `fromTheLibrary`, and how a shop product picked in step 5
shows) is measured too, as its own score with its own baseline: the empty room, then every piece a ready-made piece
stretched to its outline box at the library camera (`exactBox` of `Guide.outlines`, `placePiece`), its rows and columns lined up with the piece's whole 3D outline (`Guide.alone`), kept off the
pieces in front of it (`keepOffOthers`, from the 3D room's id render), its shadow drawn from its outline
(`castShadow`). The ready-made piece is the library's sample piece of its kind and style at its typical size
(`sampleRoom`, the sketch the AI makes real), or for a picked shop product the sketch at the room piece's own size
(the 3D room takes the product's real size): ideal pieces, the AI's own drift isn't measured, never recoloured.
Pictures in `results/images/library/`. The `shop` room has four picked products whose real sizes differ from the
plan's. Its losses are honest: a typical-size library desk or table stretched to another size distorts its top and
legs (bedroom C, dining B).

The **"realistic" score** (since 13 Dec 2026, the headline score) is the library method under real conditions, because
the ideal pieces above flatter it (99.7 while real walls look composited): twice the size (480 px wide), the room lit
by the 3D room's own daylight (its sun, in through the first window) instead of one fixed light, and every ready-made
piece as the AI really makes it: lit by the library's studio light (make-library-piece asks for "soft even daylight
from the upper left"), its colour a little off (±4% a channel), its edge rough (about a fifth of the edge pixels
gained or lost) and a soft shadow pool left under it. Pictures in `results/images/realistic/`, its own baseline. A
kept change must not drop it (more than 0.3) or any of its walls (more than 2 points) either.

Score = 100 − weighted sum (weights in `layerBench.ts`); 100 is perfect. Results go to `quality/results/`
(`latest.md`, `latest.json`, a picture per wall: truth | rebuilt | problems in red/yellow). A recorded run
(`QUALITY_RECORD=1`) adds a line to `history.jsonl`. `baseline.json` holds the best score; the benchmark fails
when the score drops more than 0.3 below it or any wall more than 2 points, so a change that makes layers worse
can't ship.

Known simplifications (worth improving): the wall is the true wall (the app finds it by colour, `wallMask`);
outlines are the visible pixels rounded (Gemini's are rougher); one option per piece (no alternatives); flat
colours with noise instead of photographs; rugs count as room, not as layers. Built method: no `matchTone`, the
edit never draws outside its region or changes the piece's shape, and the "library" method isn't measured yet.

## Rules for the layer quality agent

Each run (daily):

1. Pull `main`, install, run the checks (typecheck, `npm test`, `npm run build`, lint error count) and
   `QUALITY_RECORD=1 npm run quality` on `main` as it is: that's today's starting point. Save `results/` and
   the history line.
2. Read `results/latest.md` and the pictures of the worst walls. Pick the biggest problem (one metric on one
   or more walls) and find its cause in the app's layer code: `src/journey/wallScenes/proLayers.ts`
   (`proPiece`, `cleanEdge`, `notPieceMask`, `flatIntrusion`, `growByColours`), `composition.ts`
   (`composeWall` order), `runner.ts`, `showroom3d/scene.ts` (camera per layout box). Check `attempts.md` first,
   so an idea that failed before isn't tried again unchanged.
3. Make one focused change in the app's code (never in the benchmark's measuring). Rerun `npm run quality`
   and all checks.
4. Keep it only if the score rises by at least 0.2, no wall drops more than 2 points, and typecheck, tests and
   build pass with no new lint errors. Then add a unit test for what it fixes, commit to `main` with the score
   before → after in the message, and `QUALITY_UPDATE_BASELINE=1 npm run quality` to move the baseline.
   Otherwise revert it. Either way, add a line to `attempts.md`: date, idea, before → after, kept or reverted, why.
5. Repeat 2–4 while there is time (about 2 hours), up to 5 kept changes a day.
6. When the benchmark misses a problem seen on a real wall, add a room to `cases.ts` that shows it. Adding or
   changing cases (or how something is measured) changes the score by itself: do it as its own commit,
   re-baseline in that commit, and say so in the report. Never remove a hard case, never change weights or
   metrics to make the score look better.
7. Write `reports/YYYY-MM-DD.md`: score today vs yesterday and vs the first run, per-metric change, what was
   tried, kept and reverted, the worst walls now (with picture paths), and the next idea.

Never: raise `PICTURE_VERSION` (remaking every wall costs AI credits: recommend it in the report instead when a
kept change would visibly improve existing walls); change edge functions, migrations, secrets or Lovable
config; force-push. Follow `AGENTS.md` (the Generator PRO composite model stays).
