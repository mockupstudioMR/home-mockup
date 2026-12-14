# Layer quality — 2026-12-14 (73e9933)

**Realistic score 94.7 / 100** (the library method, the default for walls, under real conditions; see below). Cut-out method: **99.7 / 100** over 13 walls (100 = perfect). Lower is better for every metric (%).

| Metric | All walls |
|---|---|
| wrongOwner | 0.8 |
| orderInversion | 0.0 |
| overlapPieces | 0.2 |
| overlapRoom | 0.5 |
| missing | 0.0 |
| doubleCover | 0.2 |
| shadowOnFront | 0.0 |
| compositeError | 0.4 |

## Walls, worst first

| Room · wall | Score | Layers | wrongOwner | orderInversion | overlapPieces | overlapRoom | missing | doubleCover | shadowOnFront | compositeError | Most wrong pixels |
|---|---|---|---|---|---|---|---|---|---|---|---|
| bedroom · A | 99.0 | 3 | 2.9 | 0.0 | 0.0 | 2.8 | 0.0 | 0.0 | 0.0 | 0.4 | Double bed (2.7%), Nightstand (0.1%), Nightstand (0.1%) |
| dining · B | 99.4 | 5 | 0.9 | 0.0 | 1.5 | 0.1 | 0.0 | 1.4 | 0.1 | 0.9 | Dining chair (0.6%), Dining chair (0.1%), Dining chair (0.1%) |
| living-dining · B | 99.5 | 6 | 1.4 | 0.0 | 0.1 | 0.8 | 0.0 | 0.1 | 0.0 | 0.5 | Bookcase (0.8%), Dining chair (0.2%), Dining chair (0.2%) |
| bedroom · C | 99.6 | 2 | 1.3 | 0.0 | 0.2 | 0.2 | 0.0 | 0.1 | 0.2 | 0.6 | Desk chair (0.9%), Desk (0.3%) |
| living-dining · C | 99.7 | 1 | 0.9 | 0.0 | 0.0 | 0.9 | 0.0 | 0.0 | 0.0 | 0.1 | Tv unit (0.9%) |
| living · A | 99.7 | 5 | 0.8 | 0.0 | 0.0 | 0.4 | 0.0 | 0.0 | 0.0 | 0.7 | 3-seat sofa (0.3%), Coffee table (0.2%), Floor lamp (0.1%) |
| reference · A | 99.7 | 4 | 0.5 | 0.0 | 0.3 | 0.0 | 0.0 | 0.3 | 0.3 | 0.6 | Round coffee table (0.4%), Wingback armchair (0.1%), Wingback armchair (0.0%) |
| living-dining · A | 99.9 | 2 | 0.3 | 0.0 | 0.0 | 0.2 | 0.0 | 0.0 | 0.0 | 0.6 | Corner sofa (0.2%), Coffee table (0.0%) |
| terracotta · A | 99.9 | 4 | 0.3 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.4 | Drum coffee table (0.2%), Tub armchair (0.1%), Curved sofa (0.0%) |
| bedroom · D | 99.9 | 1 | 0.3 | 0.0 | 0.0 | 0.3 | 0.0 | 0.0 | 0.0 | 0.1 | Wardrobe (0.3%) |
| shop · A | 99.9 | 4 | 0.2 | 0.0 | 0.0 | 0.1 | 0.0 | 0.0 | 0.0 | 0.3 | Bookcase (0.1%), 3-seat sofa (0.1%), Armchair (0.0%) |
| dining · A | 99.9 | 2 | 0.1 | 0.0 | 0.0 | 0.1 | 0.0 | 0.0 | 0.0 | 0.1 | Sideboard (0.1%), Plant (0.0%) |
| living · C | 100.0 | 1 | 0.1 | 0.0 | 0.0 | 0.1 | 0.0 | 0.0 | 0.0 | 0.1 | Sideboard (0.1%) |

Pictures: `quality/results/images/<room>-<wall>.png` — truth | rebuilt from the layers | problems (red: shows the wrong piece or the room; yellow: a piece's own pixels missing).

## The "built" method (on trial): **99.7 / 100**

The layers built up from the empty room one piece at a time (runner.ts `buildUp`): each piece's layer is what its edit added. Scored on its own, with its own baseline.

| Metric | All walls |
|---|---|
| wrongOwner | 0.5 |
| orderInversion | 0.0 |
| overlapPieces | 0.0 |
| overlapRoom | 0.0 |
| missing | 0.1 |
| doubleCover | 0.0 |
| shadowOnFront | 0.0 |
| compositeError | 1.2 |

| Room · wall | Score | Layers | wrongOwner | orderInversion | overlapPieces | overlapRoom | missing | doubleCover | shadowOnFront | compositeError | Most wrong pixels |
|---|---|---|---|---|---|---|---|---|---|---|---|
| living-dining · B | 99.3 | 6 | 2.2 | 0.0 | 0.0 | 0.0 | 0.5 | 0.0 | 0.0 | 1.2 | Bookcase (1.8%), Dining chair (0.2%), Dining table (0.1%) |
| bedroom · C | 99.6 | 2 | 0.7 | 0.0 | 0.0 | 0.0 | 0.1 | 0.0 | 0.0 | 1.9 | Desk chair (0.6%), Desk (0.1%) |
| dining · B | 99.7 | 5 | 0.6 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 2.0 | Dining chair (0.3%), Dining chair (0.1%), Dining chair (0.1%) |
| reference · A | 99.7 | 4 | 0.6 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 1.3 | Round coffee table (0.4%), Wingback armchair (0.2%), Wingback armchair (0.0%) |
| living · A | 99.7 | 5 | 0.5 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 1.4 | Coffee table (0.3%), Side table (0.2%) |
| living-dining · C | 99.8 | 1 | 0.6 | 0.0 | 0.0 | 0.2 | 0.0 | 0.0 | 0.0 | 0.7 | Tv unit (0.6%) |
| dining · A | 99.8 | 2 | 0.6 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.6 | Plant (0.6%), Sideboard (0.0%) |
| living-dining · A | 99.8 | 2 | 0.2 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 1.6 | Coffee table (0.2%) |
| bedroom · A | 99.8 | 3 | 0.2 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 1.3 | Nightstand (0.2%) |
| terracotta · A | 99.8 | 4 | 0.2 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 1.1 | Tub armchair (0.1%), Drum coffee table (0.0%) |
| shop · A | 99.9 | 4 | 0.2 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 1.0 | Armchair (0.1%), Coffee table (0.1%), Bookcase (0.0%) |
| bedroom · D | 99.9 | 1 | 0.1 | 0.0 | 0.0 | 0.1 | 0.0 | 0.0 | 0.0 | 0.7 | Wardrobe (0.1%) |
| living · C | 99.9 | 1 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.6 |  |

Pictures: `quality/results/images/built/<room>-<wall>.png`.

## The "library" method (the default for walls, and how picked shop products show): **94.9 / 100**

Every piece a ready-made piece (runner.ts `fromTheLibrary`): the library's sample piece of its kind at its typical size, or for a picked shop product a sketch at its real size, stretched to the piece's outline box at the library camera and lined up with its whole 3D outline (`placePiece`), kept off the pieces in front of it (`keepOffOthers`), its shadow drawn from its outline (`castShadow`). Ideal pieces (the AI's own drift isn't measured), never recoloured. Scored on its own, with its own baseline.

| Metric | All walls |
|---|---|
| wrongOwner | 12.3 |
| orderInversion | 0.0 |
| overlapPieces | 0.0 |
| overlapRoom | 2.2 |
| missing | 9.9 |
| doubleCover | 0.1 |
| shadowOnFront | 0.0 |
| compositeError | 2.8 |

| Room · wall | Score | Layers | wrongOwner | orderInversion | overlapPieces | overlapRoom | missing | doubleCover | shadowOnFront | compositeError | Most wrong pixels |
|---|---|---|---|---|---|---|---|---|---|---|---|
| living-dining · B | 74.3 | 6 | 61.9 | 0.0 | 0.0 | 8.0 | 59.8 | 0.4 | 0.0 | 4.5 | Bookcase (53.8%), Dining table (7.5%), Dining chair (0.3%) |
| bedroom · D | 77.6 | 1 | 55.7 | 0.0 | 0.0 | 0.0 | 54.4 | 0.0 | 0.0 | 3.4 | Wardrobe (55.7%) |
| dining · B | 87.1 | 5 | 34.6 | 0.0 | 0.0 | 16.4 | 14.2 | 1.0 | 0.0 | 4.5 | Dining table (29.7%), Dining chair (1.7%), Dining chair (1.6%) |
| bedroom · A | 99.3 | 3 | 1.4 | 0.0 | 0.0 | 1.2 | 0.0 | 0.0 | 0.0 | 2.0 | Double bed (1.0%), Nightstand (0.2%), Nightstand (0.2%) |
| terracotta · A | 99.4 | 4 | 1.4 | 0.0 | 0.0 | 0.9 | 0.0 | 0.0 | 0.0 | 1.9 | Curved sofa (0.6%), Drum coffee table (0.3%), Tub armchair (0.2%) |
| living · A | 99.4 | 5 | 1.3 | 0.0 | 0.0 | 0.6 | 0.0 | 0.0 | 0.0 | 2.1 | Coffee table (0.6%), Armchair (0.2%), Side table (0.2%) |
| bedroom · C | 99.4 | 2 | 0.7 | 0.0 | 0.0 | 0.5 | 0.0 | 0.0 | 0.0 | 3.1 | Desk (0.5%), Desk chair (0.2%) |
| dining · A | 99.5 | 2 | 1.3 | 0.0 | 0.0 | 0.7 | 0.0 | 0.0 | 0.0 | 1.1 | Plant (1.3%) |
| living · C | 99.6 | 1 | 0.1 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 4.0 | Sideboard (0.1%) |
| living-dining · C | 99.6 | 1 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 4.2 |  |
| living-dining · A | 99.6 | 2 | 0.5 | 0.0 | 0.0 | 0.2 | 0.0 | 0.0 | 0.0 | 2.4 | Coffee table (0.4%), Corner sofa (0.1%) |
| reference · A | 99.6 | 4 | 0.6 | 0.0 | 0.0 | 0.3 | 0.0 | 0.0 | 0.0 | 1.9 | Round coffee table (0.4%), Wingback armchair (0.1%), Wingback armchair (0.1%) |
| shop · A | 99.7 | 4 | 0.5 | 0.0 | 0.0 | 0.2 | 0.0 | 0.0 | 0.0 | 1.5 | Coffee table (0.2%), Armchair (0.2%), 3-seat sofa (0.0%) |

Pictures: `quality/results/images/library/<room>-<wall>.png`.

## Realistic (the library method under real conditions): **94.7 / 100**

The library method at twice the size, the room lit by the 3D room's own daylight (its sun through the first window) instead of one fixed light, and every ready-made piece as the AI makes it: lit by the library's studio light (upper left), its colour a little off, a rough edge, a shadow pool left under it. What the ideal benchmark can't see: light that doesn't match the room, edges, leftover shadow. Scored on its own, with its own baseline.

| Metric | All walls |
|---|---|
| wrongOwner | 13.1 |
| orderInversion | 0.0 |
| overlapPieces | 0.0 |
| overlapRoom | 2.3 |
| missing | 10.5 |
| doubleCover | 0.0 |
| shadowOnFront | 0.0 |
| compositeError | 2.3 |

| Room · wall | Score | Layers | wrongOwner | orderInversion | overlapPieces | overlapRoom | missing | doubleCover | shadowOnFront | compositeError | Most wrong pixels |
|---|---|---|---|---|---|---|---|---|---|---|---|
| living-dining · B | 73.8 | 6 | 63.5 | 0.0 | 0.0 | 7.9 | 61.0 | 0.0 | 0.0 | 3.6 | Bookcase (55.1%), Dining table (7.8%), Dining chair (0.2%) |
| bedroom · D | 77.0 | 1 | 57.1 | 0.0 | 0.0 | 0.0 | 56.3 | 0.0 | 0.0 | 2.8 | Wardrobe (57.1%) |
| dining · B | 87.4 | 5 | 32.7 | 0.0 | 0.0 | 14.5 | 17.3 | 0.1 | 0.0 | 4.3 | Dining table (30.5%), Dining chair (0.7%), Dining chair (0.6%) |
| bedroom · C | 98.2 | 2 | 5.0 | 0.0 | 0.0 | 2.8 | 0.1 | 0.0 | 0.0 | 2.6 | Desk (2.6%), Desk chair (2.5%) |
| dining · A | 99.0 | 2 | 2.9 | 0.0 | 0.0 | 0.7 | 0.6 | 0.0 | 0.0 | 1.6 | Plant (1.6%), Sideboard (1.2%) |
| living · A | 99.3 | 5 | 1.6 | 0.0 | 0.0 | 1.1 | 0.0 | 0.0 | 0.0 | 2.3 | Coffee table (0.4%), Armchair (0.4%), Floor lamp (0.3%) |
| terracotta · A | 99.3 | 4 | 1.4 | 0.0 | 0.0 | 1.0 | 0.0 | 0.0 | 0.0 | 2.0 | Curved sofa (0.5%), Drum coffee table (0.3%), Tub armchair (0.3%) |
| bedroom · A | 99.4 | 3 | 1.1 | 0.0 | 0.0 | 0.6 | 0.1 | 0.0 | 0.0 | 2.4 | Double bed (0.7%), Nightstand (0.2%), Nightstand (0.2%) |
| living-dining · A | 99.5 | 2 | 0.9 | 0.0 | 0.0 | 0.5 | 0.0 | 0.0 | 0.0 | 2.5 | Coffee table (0.5%), Corner sofa (0.4%) |
| living · C | 99.5 | 1 | 1.3 | 0.0 | 0.0 | 0.0 | 0.5 | 0.0 | 0.0 | 1.1 | Sideboard (1.3%) |
| reference · A | 99.5 | 4 | 0.9 | 0.0 | 0.0 | 0.7 | 0.0 | 0.0 | 0.0 | 2.1 | Round coffee table (0.5%), 3-seat sofa (0.2%), Wingback armchair (0.2%) |
| living-dining · C | 99.5 | 1 | 1.3 | 0.0 | 0.0 | 0.0 | 0.1 | 0.0 | 0.0 | 1.3 | Tv unit (1.3%) |
| shop · A | 99.6 | 4 | 0.8 | 0.0 | 0.0 | 0.3 | 0.0 | 0.0 | 0.0 | 1.7 | Coffee table (0.2%), Bookcase (0.2%), 3-seat sofa (0.2%) |

Pictures: `quality/results/images/realistic/<room>-<wall>.png`.
