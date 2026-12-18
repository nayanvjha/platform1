## 19 December 2026, MB-05 moodboard palette from a photo, part 1 (version bump at merge)

- Additive. `MoodboardPalette`; switch `mvx_moodboard_palette` (seed 275, off). New `POST /canvas/documents/{id}/elements/{elementId}/palette` (editors; 404 FEATURE_OFF while off; 404 for a missing element, one that is not a picture, or a picture whose rights ended; 400 VALIDATION_FAILED when it cannot be read; 60 an hour). Up to five colours, heaviest first, merged under delta E 8, each with its colour family; `from` says stored or measured. Nothing is written. No legal gate.
