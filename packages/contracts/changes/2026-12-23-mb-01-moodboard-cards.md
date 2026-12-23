## 23 Dec 2026: Moodboards cards and items left behind (MB-01)

- Additive, by client feature. `MoodboardPreview` gains `tatva_ai`, and a skipped item of `MoodboardFromBoardResult` gains `title` (the name the board shows for it). Both are sent only to a client that names `moodboard_cards` in `x-tatva-client-features`; others get the old shape.
