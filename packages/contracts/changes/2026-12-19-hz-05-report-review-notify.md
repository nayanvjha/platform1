# 2026-12-19 HZ-05 follow-up: reports on reviews and review notifications

- `ReportTarget` gains `review` (migration 0275, in its own file like `project`). A report on a review only raises severity; staff decide the review in Reviews. `AdminReportTarget` gains a `review` variant. Staff-facing and report-creation only: no public or member read route returns the new value.
- Notification codes NTF-60 (new review, to the professional), NTF-61 (review removed, to its author), NTF-62 (dispute decided, to the professional). Fixed push lines, no review words, no names. They reach every ready device, Android and iOS.
- Behind `mvx_reviews`, which keeps its legal gate: counsel wording for the review text and a dispute policy. Do not switch it on for customers until that wording is recorded.
