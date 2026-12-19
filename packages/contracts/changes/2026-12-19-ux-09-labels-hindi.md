# UX-09: Hindi draft of the labels and states (19 Dec 2026)

Additive. `labels.ts` gains `HONESTY_LABELS_HI`, `STATE_COPY_HI` and `LABELS_HI_REVIEW` ('draft'), and `offlineLine` takes an optional third argument `locale` ('en' default, or 'hi'). Existing callers are unchanged. No API, database or switch change. Legal gate: none; the Hindi words say no more than the English ones (Verified is not a guarantee, Estimate is not a quote). They stay `draft` until a native reviewer is recorded (UX-09 founder gate), so `REVIEWED_LOCALES` on the phone stays English only.
