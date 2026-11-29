# Layer quality — 2026-11-29 (a84b162)

**Score 97.3 / 100** over 10 walls (100 = perfect). Lower is better for every metric (%).

| Metric | All walls |
|---|---|
| wrongOwner | 6.1 |
| orderInversion | 0.0 |
| overlapPieces | 2.5 |
| overlapRoom | 2.8 |
| missing | 1.6 |
| doubleCover | 2.8 |
| shadowOnFront | 1.2 |
| compositeError | 0.5 |

## Walls, worst first

| Room · wall | Score | Layers | wrongOwner | orderInversion | overlapPieces | overlapRoom | missing | doubleCover | shadowOnFront | compositeError | Most wrong pixels |
|---|---|---|---|---|---|---|---|---|---|---|---|
| dining · B | 92.8 | 5 | 17.2 | 0.0 | 7.2 | 11.1 | 0.0 | 8.3 | 3.1 | 1.2 | Dining table (9.0%), Dining chair (3.1%), Dining chair (2.7%) |
| living · A | 93.0 | 5 | 16.3 | 0.0 | 4.0 | 3.2 | 10.6 | 4.4 | 1.8 | 1.2 | Coffee table (7.6%), Armchair (6.3%), 3-seat sofa (1.4%) |
| living-dining · A | 95.3 | 2 | 10.2 | 0.0 | 5.3 | 0.9 | 5.0 | 5.7 | 2.6 | 0.7 | Coffee table (9.6%), Corner sofa (0.6%) |
| bedroom · C | 97.2 | 2 | 5.2 | 0.0 | 5.6 | 1.8 | 0.0 | 5.9 | 2.8 | 0.6 | Desk chair (4.5%), Desk (0.8%) |
| living-dining · B | 97.4 | 6 | 5.8 | 0.0 | 2.8 | 4.9 | 0.0 | 3.4 | 1.4 | 0.5 | Dining table (2.0%), Dining chair (1.4%), Dining chair (1.2%) |
| bedroom · A | 98.4 | 3 | 4.5 | 0.0 | 0.0 | 4.3 | 0.0 | 0.0 | 0.0 | 0.3 | Double bed (4.3%), Nightstand (0.1%), Nightstand (0.1%) |
| living-dining · C | 99.7 | 1 | 0.9 | 0.0 | 0.0 | 0.9 | 0.0 | 0.0 | 0.0 | 0.1 | Tv unit (0.9%) |
| living · C | 99.8 | 1 | 0.6 | 0.0 | 0.0 | 0.6 | 0.0 | 0.0 | 0.0 | 0.1 | Sideboard (0.6%) |
| dining · A | 99.8 | 2 | 0.5 | 0.0 | 0.0 | 0.5 | 0.0 | 0.0 | 0.0 | 0.1 | Sideboard (0.5%) |
| bedroom · D | 99.9 | 1 | 0.3 | 0.0 | 0.0 | 0.3 | 0.0 | 0.0 | 0.0 | 0.1 | Wardrobe (0.3%) |

Pictures: `quality/results/images/<room>-<wall>.png` — truth | rebuilt from the layers | problems (red: shows the wrong piece or the room; yellow: a piece's own pixels missing).
