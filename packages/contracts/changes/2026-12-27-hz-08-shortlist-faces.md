## 2026-12-27: the photo and rating on a shortlist (HZ-08)

- Additive: `GET /home-projects/{id}/shortlist/faces` and `GET /me/saved-professionals/faces` answer
  `ShortlistFaces`: the cover photo and the rating of each professional on the list who is still
  available. They are read beside the list, because installed apps read `ShortlistEntry` strictly.
- Additive: copy keys `home.blocks.ideas` and `home.blocks.ideas_sub` (UX-04).
