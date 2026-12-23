## 23 December 2026, PT-09: homes, follows and private photo questions (version bump at merge)

- Additive routes, each 404 while its switch is off. `mvx_community_follows`: `GET /community/homes`, `GET /community/homes/{id}` (whether the caller follows and may ask), `GET /community/following`, `PUT` and `DELETE /follows/{kind}/{id}`. `mvx_photo_questions`: `POST /photos/{id}/questions`, `GET /me/questions`, `GET /professionals/me/questions`, `POST /questions/{id}/answer`, `POST /questions/{id}/decline`. `mvx_photo_answers_public`: `GET /portfolio-images/{id}/questions`.
- Additive settings row `community.limits` (`CommunityLimitsSetting`): every limit is a proposal.
- Additive error codes: `FOLLOW_LIMIT_REACHED` (409), `QUESTIONS_CLOSED` (422), `QUESTION_LIMIT_REACHED` (429).
- Added enum values in requests and staff reads only: `ReportTarget`, `AdminReportTarget` and the two report events gain `photo_question` and `photo_answer`.
- Additive request fields: `POST /blocks` takes `question_id` (the professional blocks an asker, whose id the question never gives; the answer is the usual block, with the id and first name); `AdminRestore.target_type` gains `photo_question` and `photo_answer`.
- No existing member response changes. New notices use NTF-25, NTF-29 and NTF-44; installed apps accept any two-digit code and open `/notifications`.
- No follower list or count exists in any response. Migration 0399, seeds 489 to 492.
