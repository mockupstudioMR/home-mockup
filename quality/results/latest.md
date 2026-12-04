# Layer quality — 2026-12-04 (617f1bc)

**Score 99.6 / 100** over 10 walls (100 = perfect). Lower is better for every metric (%).

| Metric | All walls |
|---|---|
| wrongOwner | 0.9 |
| orderInversion | 0.0 |
| overlapPieces | 0.2 |
| overlapRoom | 0.6 |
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
| living-dining · A | 99.9 | 2 | 0.3 | 0.0 | 0.0 | 0.2 | 0.0 | 0.0 | 0.0 | 0.6 | Corner sofa (0.2%), Coffee table (0.0%) |
| bedroom · D | 99.9 | 1 | 0.3 | 0.0 | 0.0 | 0.3 | 0.0 | 0.0 | 0.0 | 0.1 | Wardrobe (0.3%) |
| dining · A | 99.9 | 2 | 0.1 | 0.0 | 0.0 | 0.1 | 0.0 | 0.0 | 0.0 | 0.1 | Sideboard (0.1%), Plant (0.0%) |
| living · C | 100.0 | 1 | 0.1 | 0.0 | 0.0 | 0.1 | 0.0 | 0.0 | 0.0 | 0.1 | Sideboard (0.1%) |

Pictures: `quality/results/images/<room>-<wall>.png` — truth | rebuilt from the layers | problems (red: shows the wrong piece or the room; yellow: a piece's own pixels missing).

## The "built" method (on trial): **98.6 / 100**

The layers built up from the empty room one piece at a time (runner.ts `buildUp`): each piece's layer is what its edit added. Scored on its own, with its own baseline.

| Metric | All walls |
|---|---|
| wrongOwner | 2.6 |
| orderInversion | 0.0 |
| overlapPieces | 1.2 |
| overlapRoom | 0.6 |
| missing | 1.5 |
| doubleCover | 0.9 |
| shadowOnFront | 2.4 |
| compositeError | 1.3 |

| Room · wall | Score | Layers | wrongOwner | orderInversion | overlapPieces | overlapRoom | missing | doubleCover | shadowOnFront | compositeError | Most wrong pixels |
|---|---|---|---|---|---|---|---|---|---|---|---|
| living-dining · B | 95.0 | 6 | 12.0 | 0.0 | 0.8 | 0.3 | 10.3 | 0.5 | 3.1 | 1.7 | Bookcase (11.2%), Dining table (0.5%), Dining chair (0.2%) |
| bedroom · C | 96.6 | 2 | 7.1 | 0.0 | 2.4 | 2.5 | 4.2 | 0.6 | 2.4 | 2.1 | Desk chair (5.1%), Desk (1.9%) |
| dining · B | 98.3 | 5 | 1.9 | 0.0 | 2.5 | 1.3 | 0.0 | 2.4 | 6.7 | 2.1 | Dining table (1.4%), Dining chair (0.3%), Dining chair (0.2%) |
| living · A | 98.7 | 5 | 0.6 | 0.0 | 3.7 | 0.1 | 0.0 | 3.8 | 4.8 | 1.4 | Side table (0.3%), Coffee table (0.3%) |
| living-dining · A | 99.0 | 2 | 0.2 | 0.0 | 2.2 | 0.0 | 0.0 | 2.1 | 7.4 | 1.6 | Coffee table (0.1%), Corner sofa (0.1%) |
| dining · A | 99.2 | 2 | 2.3 | 0.0 | 0.0 | 1.7 | 0.0 | 0.0 | 0.0 | 0.8 | Sideboard (1.4%), Plant (0.9%) |
| bedroom · D | 99.5 | 1 | 1.2 | 0.0 | 0.0 | 0.1 | 0.4 | 0.0 | 0.0 | 0.7 | Wardrobe (1.2%) |
| bedroom · A | 99.7 | 3 | 0.5 | 0.0 | 0.0 | 0.4 | 0.0 | 0.0 | 0.0 | 1.3 | Nightstand (0.3%), Nightstand (0.2%) |
| living-dining · C | 99.8 | 1 | 0.5 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.7 | Tv unit (0.5%) |
| living · C | 99.9 | 1 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.0 | 0.6 |  |

Pictures: `quality/results/images/built/<room>-<wall>.png`.
