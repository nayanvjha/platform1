## 22 December 2026, UX-06 FR-7: the notes on linked saves (version bump at merge)

- Additive. New in `project-spine.ts`: `ProjectSavedNotes`, `SAVED_NOTES_MAX` (20). New route `GET /home-projects/{id}/saved-notes` (session, any member), 404 FEATURE_OFF unless `smc_journey` and `project_spine` are on. No migration: the note is the existing `board_items.item_note` (0038). This corrects deviation 2 of UX-06 part 1.
- Deviation 1: the lines are read from the linked boards, not written into the brief, so nothing is copied and unlinking a board takes them away.
- Deviation 2: a note is shown whole (up to its existing 280 characters), not cut at 140, so AC-6 holds.
- Deviation 3: only the person who wrote a note sees it. INT-01 decides who else may.
- Legal gate: none. No new spend.
