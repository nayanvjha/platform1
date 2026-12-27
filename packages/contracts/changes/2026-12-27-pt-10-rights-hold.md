## 27 Dec 2026: hold content on a valid rights notice (PT-10 FR-6)

- Added staff routes: `POST /admin/removal-requests/{id}/hold` (`RemovalHold`) and `GET /admin/removal-requests/holds` (`RemovalHoldList`). Both answer 404 while `mvx_rights_notice` is off.
- `RemovalRequest`, `RemovalRequestList` and every answer an installed app reads keep their shape. The notice to the publisher uses the existing code NTF-33.
