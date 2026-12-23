## 23 December 2026, PT-02 FR-6: the Ideas filter "Made with Tatva AI" (version bump at merge)

- Additive. New: `GET /studio/tatva-ai` (`TatvaAiConceptsQuery`, `TatvaAiConceptList`), behind the
  existing `studio` switch: reviewed, published Tatva AI concepts only, every one labelled
  `ai_concept`, none with a maker. No existing answer changes; the Ideas feed never asks for it.
