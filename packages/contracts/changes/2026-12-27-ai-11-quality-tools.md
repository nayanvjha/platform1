## 27 Dec 2026: AI-11 quality tools, AI-09 suggested product review

- Additive: `ai-acceptance.ts` with the acceptance figures `AI-Q1` to `AI-Q11`, `AiCandidateStats`, `AiEvalStatsFile`, `judgeCandidate` and `chooseCandidate`. The report script and the console comparison share them. A rating verdict needs 3 raters on every picture; below that it is NO DATA.
- Additive: the candidate matrix (`RoomEvalCandidate`, `RoomEvalCandidateMatrix`), optional `candidate` on `RoomEvalSummary`, optional `style` and `openings` on `RoomEvalCase`, and optional `style`, `openings`, `image_latency_ms` and `image_cost_paise` on `RoomEvalCaseResult`. Stored runs without them still parse.
- Additive: `OpeningCheck` (`openings_v1`) and optional `openings` on `OutputQualityChecks`, which is staff only and dropped from member answers.
- Additive: new staff routes `GET /admin/ai/eval-runs/comparison`, `GET /admin/ai/eval-runs/{id}/images/next`, `POST /admin/ai/eval-runs/{id}/images/ratings`, `GET` and `POST /admin/ai/match-reviews`. No answer an installed app reads has changed.
