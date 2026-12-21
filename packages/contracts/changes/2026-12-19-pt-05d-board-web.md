## 19 December 2026, PT-05 collaborative boards, web board page (version bump at merge)

- No contract change. The web gains `/boards` and `/boards/{id}` (signed in, behind `mvx_board_collab` and the member shell; a plain 404 while off) over the routes PT-05 parts 1 to 3 added. `SiteFeatures.boardCollab` is optional and present only while on. A view-only link is still made in the Tatva app; the web shows who can see the board and changes it between Private and Invite only.
- No new switch. Legal gate: none.

- `site_nav_clicked.item` gains `boards` (the member Boards link). Additive.
