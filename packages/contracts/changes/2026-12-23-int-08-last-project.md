# INT-08: continue where you left off

- New `GET` and `PUT /me/last-project`, behind `mvx_journey_notices` (404 while off). `PUT` takes `{ kind: 'project' | 'job', id }` and answers 204; `GET` answers `{ last: { project_id, name, job_id } | null }`.
- Additive: no existing route or field changes, and builds that do not know it keep offering the project that changed last.
