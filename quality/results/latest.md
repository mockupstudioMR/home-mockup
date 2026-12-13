# Layer quality — 2026-12-13 (f12761e)

**Score 99.7 / 100** over 12 walls (100 = perfect). Lower is better for every metric (%).

| Metric | All walls |
|---|---|
| wrongOwner | 0.8 |
| orderInversion | 0.0 |
| overlapPieces | 0.2 |
| overlapRoom | 0.5 |
| missing | 0.0 |
| doubleCover | 0.2 |
| shadowOnFront | 0.1 |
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
| shop · A | 99.9 | 4 | 0.2 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 1.0 | Armchair (0.1%), Coffee table (0.1%), Bookcase (0.0%) |
| bedroom · D | 99.9 | 1 | 0.1 | 0.0 | 0.0 | 0.1 | 0.0 | 0.0 | 0.0 | 0.7 | Wardrobe (0.1%) |
| living · C | 99.9 | 1 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.6 |  |

Pictures: `quality/results/images/built/<room>-<wall>.png`.

## The "library" method (the default for walls, and how picked shop products show): **91.7 / 100**

Every piece a ready-made piece (runner.ts `fromTheLibrary`): the library's sample piece of its kind at its typical size, or for a picked shop product a sketch at its real size, stretched to the piece's outline box at the library camera and lined up with its whole 3D outline (`placePiece`), kept off the pieces in front of it (`keepOffOthers`), its shadow drawn from its outline (`castShadow`). Ideal pieces (the AI's own drift isn't measured), never recoloured. Scored on its own, with its own baseline.

| Metric | All walls |
|---|---|
| wrongOwner | 20.9 |
| orderInversion | 0.0 |
| overlapPieces | 0.0 |
| overlapRoom | 3.6 |
| missing | 15.9 |
| doubleCover | 0.1 |
| shadowOnFront | 0.0 |
| compositeError | 3.3 |

| Room · wall | Score | Layers | wrongOwner | orderInversion | overlapPieces | overlapRoom | missing | doubleCover | shadowOnFront | compositeError | Most wrong pixels |
|---|---|---|---|---|---|---|---|---|---|---|---|
| living-dining · B | 71.1 | 6 | 69.7 | 0.0 | 0.0 | 8.7 | 67.4 | 0.6 | 0.0 | 4.6 | Bookcase (58.9%), Dining table (8.7%), Dining chair (0.9%) |
| bedroom · D | 74.1 | 1 | 64.2 | 0.0 | 0.0 | 0.0 | 63.1 | 0.0 | 0.0 | 3.7 | Wardrobe (64.2%) |
| dining · B | 82.4 | 5 | 45.4 | 0.0 | 0.0 | 17.9 | 26.2 | 0.2 | 0.0 | 4.9 | Dining table (38.7%), Dining chair (2.1%), Dining chair (1.7%) |
| bedroom · C | 93.0 | 2 | 21.2 | 0.0 | 0.0 | 8.8 | 3.0 | 0.1 | 0.0 | 3.5 | Desk (16.9%), Desk chair (4.3%) |
| dining · A | 93.3 | 2 | 17.6 | 0.0 | 0.0 | 1.7 | 12.7 | 0.0 | 0.0 | 1.8 | Sideboard (13.3%), Plant (4.3%) |
| bedroom · A | 96.3 | 3 | 9.2 | 0.0 | 0.0 | 1.7 | 6.0 | 0.0 | 0.0 | 2.9 | Double bed (7.7%), Nightstand (0.8%), Nightstand (0.8%) |
| living-dining · A | 96.6 | 2 | 8.3 | 0.0 | 0.1 | 0.4 | 6.3 | 0.1 | 0.1 | 3.2 | Corner sofa (7.9%), Coffee table (0.5%) |
| living · C | 97.8 | 1 | 5.2 | 0.0 | 0.0 | 0.0 | 3.1 | 0.0 | 0.0 | 4.0 | Sideboard (5.2%) |
| reference · A | 98.0 | 4 | 5.0 | 0.0 | 0.0 | 1.6 | 2.4 | 0.0 | 0.0 | 2.6 | Round coffee table (4.5%), 3-seat sofa (0.4%), Wingback armchair (0.1%) |
| living · A | 98.5 | 5 | 4.2 | 0.0 | 0.0 | 1.8 | 0.4 | 0.0 | 0.0 | 2.3 | Floor lamp (1.6%), Coffee table (1.5%), Side table (0.5%) |
| shop · A | 99.5 | 4 | 1.2 | 0.0 | 0.0 | 0.3 | 0.0 | 0.0 | 0.0 | 1.6 | 3-seat sofa (0.5%), Coffee table (0.4%), Armchair (0.3%) |
| living-dining · C | 99.6 | 1 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 4.1 |  |

Pictures: `quality/results/images/library/<room>-<wall>.png`.
