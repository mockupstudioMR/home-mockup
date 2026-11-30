# Layer quality — 2026-11-30 (f081d88)

**Score 98.4 / 100** over 10 walls (100 = perfect). Lower is better for every metric (%).

| Metric | All walls |
|---|---|
| wrongOwner | 3.8 |
| orderInversion | 0.0 |
| overlapPieces | 1.3 |
| overlapRoom | 1.2 |
| missing | 1.6 |
| doubleCover | 1.3 |
| shadowOnFront | 0.6 |
| compositeError | 0.5 |

## Walls, worst first

| Room · wall | Score | Layers | wrongOwner | orderInversion | overlapPieces | overlapRoom | missing | doubleCover | shadowOnFront | compositeError | Most wrong pixels |
|---|---|---|---|---|---|---|---|---|---|---|---|
| living · A | 95.0 | 5 | 12.8 | 0.0 | 0.0 | 1.5 | 10.6 | 0.0 | 0.0 | 1.2 | Armchair (6.1%), Coffee table (5.6%), 3-seat sofa (0.5%) |
| dining · B | 97.1 | 5 | 6.1 | 0.0 | 4.3 | 3.5 | 0.0 | 4.5 | 1.7 | 0.8 | Dining table (2.4%), Dining chair (2.4%), Dining chair (1.3%) |
| living-dining · A | 97.3 | 2 | 7.4 | 0.0 | 0.0 | 0.5 | 5.0 | 0.0 | 0.0 | 0.7 | Coffee table (6.6%), Corner sofa (0.8%) |
| bedroom · C | 97.7 | 2 | 3.6 | 0.0 | 5.7 | 0.2 | 0.0 | 6.0 | 2.8 | 0.6 | Desk chair (3.4%), Desk (0.2%) |
| living-dining · B | 98.1 | 6 | 3.9 | 0.0 | 2.8 | 2.4 | 0.0 | 2.8 | 1.4 | 0.4 | Dining chair (1.3%), Dining table (1.3%), Dining chair (1.0%) |
| bedroom · A | 98.8 | 3 | 3.5 | 0.0 | 0.0 | 3.3 | 0.0 | 0.0 | 0.0 | 0.4 | Double bed (3.2%), Nightstand (0.1%), Nightstand (0.1%) |
| living-dining · C | 99.9 | 1 | 0.2 | 0.0 | 0.0 | 0.2 | 0.0 | 0.0 | 0.0 | 0.1 | Tv unit (0.2%) |
| living · C | 100.0 | 1 | 0.1 | 0.0 | 0.0 | 0.1 | 0.0 | 0.0 | 0.0 | 0.1 | Sideboard (0.1%) |
| dining · A | 100.0 | 2 | 0.1 | 0.0 | 0.0 | 0.1 | 0.0 | 0.0 | 0.0 | 0.1 | Sideboard (0.1%) |
| bedroom · D | 100.0 | 1 | 0.1 | 0.0 | 0.0 | 0.1 | 0.0 | 0.0 | 0.0 | 0.1 | Wardrobe (0.1%) |

Pictures: `quality/results/images/<room>-<wall>.png` — truth | rebuilt from the layers | problems (red: shows the wrong piece or the room; yellow: a piece's own pixels missing).
