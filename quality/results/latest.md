# Layer quality — 2026-12-02 (b7154cc)

**Score 99.3 / 100** over 10 walls (100 = perfect). Lower is better for every metric (%).

| Metric | All walls |
|---|---|
| wrongOwner | 1.8 |
| orderInversion | 0.0 |
| overlapPieces | 0.2 |
| overlapRoom | 0.2 |
| missing | 0.9 |
| doubleCover | 0.1 |
| shadowOnFront | 0.1 |
| compositeError | 0.4 |

## Walls, worst first

| Room · wall | Score | Layers | wrongOwner | orderInversion | overlapPieces | overlapRoom | missing | doubleCover | shadowOnFront | compositeError | Most wrong pixels |
|---|---|---|---|---|---|---|---|---|---|---|---|
| living · A | 97.6 | 5 | 6.3 | 0.0 | 0.0 | 0.6 | 4.5 | 0.0 | 0.0 | 0.7 | Coffee table (5.6%), 3-seat sofa (0.3%), Armchair (0.3%) |
| living-dining · A | 97.6 | 2 | 6.4 | 0.0 | 0.0 | 0.2 | 4.5 | 0.0 | 0.0 | 0.6 | Coffee table (5.9%), Corner sofa (0.5%) |
| dining · B | 99.1 | 5 | 2.1 | 0.0 | 1.2 | 0.1 | 0.0 | 0.9 | 0.4 | 0.9 | Dining chair (0.8%), Dining chair (0.6%), Dining chair (0.4%) |
| bedroom · C | 99.6 | 2 | 1.2 | 0.0 | 0.2 | 0.2 | 0.0 | 0.1 | 0.2 | 0.6 | Desk chair (0.8%), Desk (0.4%) |
| living-dining · B | 99.6 | 6 | 1.0 | 0.0 | 0.2 | 0.1 | 0.0 | 0.2 | 0.0 | 0.5 | Dining chair (0.5%), Dining chair (0.2%), Dining chair (0.2%) |
| bedroom · A | 99.8 | 3 | 0.6 | 0.0 | 0.0 | 0.5 | 0.0 | 0.0 | 0.0 | 0.5 | Double bed (0.5%), Nightstand (0.1%), Nightstand (0.1%) |
| living-dining · C | 99.9 | 1 | 0.2 | 0.0 | 0.0 | 0.2 | 0.0 | 0.0 | 0.0 | 0.1 | Tv unit (0.2%) |
| living · C | 100.0 | 1 | 0.1 | 0.0 | 0.0 | 0.1 | 0.0 | 0.0 | 0.0 | 0.1 | Sideboard (0.1%) |
| dining · A | 100.0 | 2 | 0.1 | 0.0 | 0.0 | 0.1 | 0.0 | 0.0 | 0.0 | 0.1 | Sideboard (0.1%) |
| bedroom · D | 100.0 | 1 | 0.1 | 0.0 | 0.0 | 0.1 | 0.0 | 0.0 | 0.0 | 0.1 | Wardrobe (0.1%) |

Pictures: `quality/results/images/<room>-<wall>.png` — truth | rebuilt from the layers | problems (red: shows the wrong piece or the room; yellow: a piece's own pixels missing).
