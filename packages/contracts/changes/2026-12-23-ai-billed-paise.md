## 23 Dec 2026: the real cost of a Tatva AI text call

- Additive, server side only: `StructuredResult.billed_paise` (optional), the cost of an answered call
  from the tokens the provider reported. `ai_runs.cost_paise` now records it; the upper estimate stays
  for the check before spending and for failed calls. No API answer changes shape.
