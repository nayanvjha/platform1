## 2026-12-28: one amount for the small parts of a piece

- Additive: `COST_LOT`, the unit of a cost sheet line that holds one amount for a whole piece on one
  project. A firm gives its price for what the plan names and does not count (screws, edge band, drawer
  boxes), and `left_out` no longer names those parts. `scope: 'firm'` is refused for it.
