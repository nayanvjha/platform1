## 23 December 2026, PT-05: comments on a shared board (version bump at merge)

- Additive, behind the existing `mvx_board_collab`. New: `GET /boards/{id}/comments` (`BoardComments`),
  `POST /boards/{id}/comments` (`CreateBoardComment`, 201 `BoardComment`) and
  `DELETE /boards/{id}/comments/{commentId}` (204). The owner, an editor and a commenter may add; a
  viewer reads with `can_comment` false; anyone else, and a member blocked with the owner, reads 404.
- The role `commenter` is not new: installed apps have read it since the first board members route.
