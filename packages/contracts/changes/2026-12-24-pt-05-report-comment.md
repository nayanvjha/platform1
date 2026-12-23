## 24 Dec 2026, PT-05: report a comment on a shared board

- Additive: `board_comment` is a report target (`POST /reports`, by the comment's id) and a staff case; `POST /admin/restore` takes it too. 404 while `mvx_board_collab` is off and for anyone who is not on the board; 422 for one's own.
- Additive: `POST /blocks` accepts `board_comment_id`, so whoever wrote a comment can be blocked without their id being sent to anyone.
