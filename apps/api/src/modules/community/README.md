# community module

Design Studio community (29-KNOWLEDGE-BASE/03_DESIGN_STUDIO/COMMUNITY). One module for member posts,
likes, comments, follows and member profiles (D-TC-32). Phase 1 (community run order step 11) lands
only the switch route; later phases append their routes here. Conventions:
`docs/community-conventions.md`.

| Route | Access | What |
|---|---|---|
| `GET /community/status` | optional (guests too) | `{ enabled, foryou, web }` from `features.community`, `features.studio_foryou`, `features.studio_web` (seed 022). Never 404 |
| `POST` and `DELETE /studio/designs/{id}/hide` | session, active | TC-6a "Not for me" on a Studio design (idea or library): `{ hidden }`, idempotent; the design's own 404 when the member cannot open it; bucket `L-HIDE` (`limits.rate.studio_hide_per_min`, 60) (D-TC-93) |
| `POST` and `DELETE /ideas/{id}/hide` | session, active | The same for an idea (`IDEA_NOT_FOUND`) |
| `GET /community/homes`, `GET /community/homes/{id}` | optional | PT-09: published homes, newest first (city, room, style), and the caller's follow and ask state on one. 404 while `mvx_community_follows` is off |
| `GET /community/following` | session | PT-09: homes from followed professionals, with the caller's own follows on the first page. Same switch |
| `PUT` and `DELETE /follows/{kind}/{id}` | session, active | PT-09: private follow; no route returns a follower list or count. Same switch; `board` also needs `mvx_member_publish` |
| `POST /photos/{id}/questions`, `GET /me/questions` | session (write: active) | PT-09: the asker's side. 404 while `mvx_photo_questions` is off |
| `GET /professionals/me/questions`, `POST /questions/{id}/answer`, `POST /questions/{id}/decline` | professional (write: active) | PT-09: the professional's side; another professional's question is 404. Same switch |
| `GET /portfolio-images/{id}/questions` | optional | PT-09: published answers. 404 while `mvx_photo_answers_public` is off (legal gate, CQ-05 and CQ-07) |

The PT-09 routes answer `404 NOT_FOUND` behind their own three switches and do not read
`features.community`. Their limits are one settings row, `community.limits`. Every other later route
answers `404 COMMUNITY_DISABLED` while `features.community` is off.
