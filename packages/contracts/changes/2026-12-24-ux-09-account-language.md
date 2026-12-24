# 2026-12-24: the language choice on the account (UX-09)

`PATCH /me` accepts `locale: 'hi-IN'` as well as `'en-IN'`. Additive: `Me.locale` was already any string, so installed apps read it as before, and no server text depends on it. `LABELS_HI_REVIEW` is now a record (`CopyReview`) that cannot say `reviewed` without a reviewer and a day; nothing in the apps reads it.
