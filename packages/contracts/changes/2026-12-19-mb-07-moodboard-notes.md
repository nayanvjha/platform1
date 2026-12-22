## 19 December 2026, MB-07 notes for the professional, part 1 (version bump at merge)

- Additive. `MoodboardNotesSummary`; switch `mvx_moodboard_notes` (seed 321, off). New `GET /canvas/documents/{id}/notes-summary` (readers; 404 FEATURE_OFF while off): sticky notes and open comment threads as lines `{ kind, element_id, thread_id, name, text, line }`, top to bottom then left to right, up to 200, text cut at 300 characters. Code only, nothing written. No migration. No legal gate.
