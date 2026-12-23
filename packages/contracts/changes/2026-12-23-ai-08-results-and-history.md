## 23 December 2026, AI-08: results on the web, what each version was made from (version bump at merge)

- Additive, no new switch, no migration. New client feature `ai_results` (`x-tatva-client-features`).
- `GET /ai/status`: `retention_days` (from `ai.retention_days.unkept_output_days`) for a client that names `ai_results`. A client that does not gets the same answer as before.
- `GET /workspace/projects/{id}`: with `mvx_ai_results` on and a client that names `ai_results`, versions carry `instruction_summary` (the member's own words) and `model`, as they already do with `studio_workspace_v2`.
- Legal gate: none.
