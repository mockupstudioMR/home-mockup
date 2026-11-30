# Layer quality: attempts

One line per idea tried by the layer quality agent: date · idea · score before → after · kept / reverted · why.

- 2026-11-29 · baseline: benchmark set up (4 rooms, 10 walls) · 97.3 · — · first findings: pieces in a rug's colour lose pixels to `flatIntrusion` (living A: armchair half, coffee table legs); old floor stays under a dining table (dining B)
- 2026-11-30 · start on main 07e6484 · 97.33 · — · same as yesterday
- 2026-11-30 · peel the edge ring by ring (`peelEdge`, cleanEdge r + 1 rings deep): an outline 2 px past the piece kept a 1 px band of old floor · 97.33 → 97.61 · kept (3654fbd) · dining B 92.8 → 95.2
- 2026-11-30 · edge pixel inside another piece's outline and unlike this piece's inside (max step > 40) is dropped · 97.61 → 97.68 (97.75 at step 20) · reverted · too small; a threshold of 20 would be tuning to the benchmark's noise. Superseded by the region-wide colour rule below
- 2026-11-30 · shadow-tolerant `far` in cleanEdge (room darkened down to 45% counts as room for every edge pixel) · 97.61 → 97.55 (0.6: 97.69 but dining B −1.6) · reverted · peeled into pieces whose colour is a darker room colour (missing up)
- 2026-11-30 · each floor darkening goes to the nearer piece's shadow only (half each when halfway), so it isn't multiplied in twice · 97.61 → 97.61 (compositeError 0.45 → 0.42) · reverted from main, pushed as branch `layer-quality/shadow-once` · visibly removes near-black blocks under dining chairs (dining B), but the benchmark barely weighs it
- 2026-11-30 · contact-shadow rim: an edge pixel that is the empty room evenly darkened (residual ≤ 8, 45–97% as bright) goes, unless the piece's inside looks like that too (first tried: unless a neighbour looks like it, which blocked everything) · 97.61 → 97.90 · kept (d516f86) · bed, table, chairs lose their band of shadowed floor
- 2026-11-30 · in the overlap of two outlines, a pixel close to the other piece's colours and > 2× further from this piece's own goes (`dropOthersColours`) · 97.90 → 98.37 · kept (f081d88) · table legs ↔ chairs, coffee table ↔ sofa
- 2026-11-30 · area border counts as outline edge (bed foot at the picture's bottom kept 2 rows of rug) · 98.37 → 98.42 · reverted · too small
- 2026-11-30 · SHADOW_MIN 0.45 → 0.35 / 0.3 (shadow where two pieces' shadows meet is darker) · 98.37 → 98.49 / 98.51 · reverted · too small, and only tuning a constant
