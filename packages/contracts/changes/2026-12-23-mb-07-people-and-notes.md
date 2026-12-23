## 23 Dec 2026: who can open a moodboard, and a note with a line (MB-07)

- Additive. `GET /canvas/documents/{id}/access` (`CanvasAccessList`) and `POST /canvas/documents/{id}/invites` (`CanvasInviteCreate`, `CanvasInvite`). Behind `mvx_moodboard_notes`.
- Additive. A `group` element's props may carry `callout_for`, the item its note points at. Installed apps read props as a loose record, so nothing breaks.
- Migration 0361 adds the nullable `canvas_shares.invitee_user_id`. A row with it set is a person's own access, never a link: a query that lists or counts links must add `invitee_user_id IS NULL`.
