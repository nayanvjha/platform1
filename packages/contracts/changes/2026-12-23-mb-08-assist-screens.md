# MB-08: suggestions on a moodboard

- `GET /canvas/documents/{id}/assist` (new): the caller's last run here, kept a day.
- `GET /canvas/documents/{id}/assist/{runId}/preview/{direction}` (new): what a direction would add; nothing is written.
- `MoodboardAssistState` gains `brief`. No released app reads it: `mvx_moodboard_assist` has never been on.
