## 19 December 2026, AI-12 part 1, Save and share step and stop sharing (version bump at merge)

- Additive. New feature switch `mvx_ai_save_share` (area Room photo and Tatva AI, requires `ai_workspace`, stored off, seed 311): one Save and share sheet on the phone results screen. It calls the existing keep, project attach, share and export actions, so their own switches still decide what is offered.
- New export `AI_CONCEPT_LABEL` ("Tatva AI concept, not measured"), `AI_CONCEPT_NOT_TO_SCALE` and `aiConceptLabelLine(date)` in `ai-label.ts`: the one wording of the concept label. No schema field changes.
- New route `POST /rooms/versions/{versionId}/shares/revoke-all` (200 `{ revoked }`, idempotent, owner only, one audit row `redesign_share.revoke_all`). Older apps never call it.
- Legal gate: none. Not in this part: the concept record on the project (INT-02), the label drawn on export files (changes the export job's mark; waits for a decision on the mark wording).
