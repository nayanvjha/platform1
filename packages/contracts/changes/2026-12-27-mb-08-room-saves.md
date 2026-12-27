# MB-08: this room's saves first

- `GET /canvas/documents/{id}/import-candidates` takes an optional `room` (a `RoomType`). On the `boards` tab the saves of that room on the project's boards come first, the newest first. Without it, and on every other tab, the answer is as before. No answer changes shape.
