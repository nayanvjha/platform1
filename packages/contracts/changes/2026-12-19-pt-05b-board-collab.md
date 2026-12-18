## 19 December 2026, PT-05 collaborative boards, server part 2 (version bump at merge)

- Additive. `BoardAddedBy`, `BOARD_INVITE_LINK_DAYS` (7), `BoardInviteLink`, `JoinBoardByLink`, `JoinedBoard`, `BoardPrivacy`, `SetBoardPrivacy`, `BoardPrivacyState` for the new routes `POST /boards/{id}/member-items`, `DELETE /boards/{id}/member-items/{itemId}`, `GET /boards/{id}/added-by`, `GET/PUT /boards/{id}/privacy`, `POST/DELETE /boards/{id}/invite-link` and `POST /boards/invite-links/join`. All 404 while `mvx_board_collab` is off; `public` privacy answers 422 `CANNOT_PUBLISH` until PT-08. No existing shape changes.
- Migrations 0221 (`board_privacy` gains `collaborative`, `link`, `public`) and 0222 (`board_invite_links`, token hash only). No new switch. Legal gate: none.
