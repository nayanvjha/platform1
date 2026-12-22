## 22 December 2026, UX-06 part 1: make a project from saved boards (version bump at merge)

- Additive. New in `project-spine.ts`: `HomeProjectFromBoards`, `HomeProjectFromBoardsResult`, `FROM_BOARDS_MAX` (20), `FROM_BOARDS_DEFAULT_NAME` ("My home"). New route `POST /home-projects/from-boards` (session, `Idempotency-Key`), 404 FEATURE_OFF unless `smc_journey` and `project_spine` are on. No migration, no new switch. Older apps ignore it.
- Deviation 1: more than 20 boards is 400 VALIDATION_FAILED (the body schema), not 422 as the prompt says, matching every other body limit.
- Deviation 2: FR-7 ("Liked because" lines from a note on each save) is not in this part. `board_items.note_text` holds note cards only, so a per-save note needs a migration and a save-sheet field; it comes with the phone part.
- Legal gate: none. No new spend.
