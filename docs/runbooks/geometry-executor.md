# Runbook: geometry previews, the executor and Tatva AI furniture parts

Written for AHS-P11.3 (13 Dec 2026). **Status: for founder review.** Covers the `geom-eval` job (3D previews of furniture pieces), its engine (Manifold, run in a locked-down child process), Tatva AI furniture part proposals (`part_model`) and their automatic repairs, and the Tatva AI monthly spend limit. Every threshold below is **proposed, not measured**: the AHS-P10.5 load run has not happened yet.

## Words used here
- **Preview job**: one `geometry_jobs` record. It waits (`queued`), runs, then ends `done`, `failed` or `cancelled`.
- **Executor**: the engine that builds the 3D shape. `manifold` is the recorded engine (D-AHS-02); `ts-box` is a simple built-in fallback. Sculta is not adopted (D-AHS-11) and its licence question (D-AHS-01) is not cleared.
- **Checksum**: a fingerprint (SHA-256) of the installed `manifold.wasm` file. The worker compares it with the pinned value in code.

## The controls
There are two ways in, depending on the key.

**Geometry keys (`geometry.*`): the settings command.** It runs in the `api` service from your laptop with the Railway command line (see [README.md](README.md), "Commands"). Get is for Ops and Super admin; set is Super admin only and asks for a reason that goes to the audit log. Always `get` first and write down the old value.

```
railway ssh --service api --environment staging -- "node dist/cli/settings.js get --by <your staff email> --key geometry.executor_enabled"
railway ssh --service api --environment staging -- "node dist/cli/settings.js set --by <your staff email> --key geometry.executor_enabled --value false --reason 'Manifold previews failing, incident <date>'"
railway ssh --service api --environment staging -- "node dist/cli/settings.js set --by <your staff email> --key geometry.eval --value '{\"concurrency\":1}' --reason 'Preview backlog, incident <date>'"
```

The reason must not contain a semicolon. Swap `staging` for `production` only with the founder's yes.

**Tatva AI keys (`ai.*`): the console.** The settings command refuses every `ai.*` key on purpose. Use **Tatva AI settings** in the console (Super admin, reason asked and audited), which calls `POST /admin/ai/settings`. Production has no console yet: see "Open items" at the end.

| To do this | Where | Change | Undo |
|---|---|---|---|
| Turn the Manifold engine off (previews fall back to `ts-box`) | settings command | `geometry.executor_enabled` to `false` | `true` |
| Fewer previews at once (default 2) | settings command | `geometry.eval` to `{"concurrency":1}` | the old value |
| Pause Tatva AI part proposals only | Tatva AI settings | add `part_model` to the paused list | remove it |
| Stop all preview building | Tatva AI settings | add `geom_eval` to the paused list | remove it |
| Full stop of all Tatva AI and geometry work | Tatva AI settings | kill switch on | off |
| Change the preview time limit (`ai.timeouts_ms`, default 10,000 ms, an estimate) | no staff path | a developer changes it | the old value |

Running API processes see a change within 60 seconds; the worker reads the controls again each time it picks up a preview job. The paused list is saved whole: keep what was already paused.

## How you find out
- **Sentry, worker:** an event `geom-eval failed: <code>` tagged `job=geom-eval`, `capability` (`part_model` for a Tatva AI proposal preview, else `geom_eval`), `failure_class` (`geometry` or `internal`), `error_code`, `executor_id`, `executor_version`, `timed_out`. The `geometry` context has the job id, exit code, wall time, peak memory and, for an engine failure, only the error's class name. It never holds the spec, part names or member words. A cancelled job sends nothing.
- **Sentry, worker start:** context `geometry_executor` (id, version, checksum) on every event. A checksum problem is a `fatal` event tagged `failure_class=checksum`, and the worker log says `manifold.wasm checksum mismatch`.
- **Sentry, API:** `part_model turn failed: <class>` tagged `capability=part_model`, `failure_class` (`geometry`, `model`, `prompt`, `retrieval`), `repair_count` (0 to 2), `model_id`, `stop` and `reason`. Kill switch, pause and budget stops send nothing (they are deliberate).
- **Console, Queues page:** the "Geometry previews and Tatva AI parts" block: jobs by status for the last hour and day, timeouts, failure rate, slowest 5 % times, error codes, engine versions, proposals and repairs this month, and the share of the monthly limit used (`GET /admin/ops/geometry`).
- **No console (production today):** run [sql/ahs-health.sql](sql/ahs-health.sql) read-only. It gives the same numbers plus model failures by provider.
- **Not on the failed-jobs list:** a failed preview ends inside the job, so it never appears under "Failed jobs waiting for a look" and has nothing to retry. The member asks again.
- **Counts only, no Sentry event:** records the `geom-reaper` job ends as `TIMED_OUT` after a dead or stuck worker. A rising timeout count with no matching Sentry events points at worker restarts.

## Alerts (prepared, not created)
These are standing rules in Sentry or Railway, so they are created only after the founder says yes. None exists today. Until then, Ops check the Queues page or the SQL once a day.

| Signal | Proposed threshold | Rests on | Who is told | First action |
|---|---|---|---|---|
| Geometry failure rate | over 5 % of done plus failed in an hour, with at least 20 jobs | estimate; AHS-P10.5 not run | developer | "Failures" below |
| Timeouts | 3 or more `TIMED_OUT` in an hour | 10,000 ms limit is an estimate (doc 18 section 6) | developer | "Timeouts" below |
| Queue wait p95 | over 30 s in an hour | AHS-P10.5 poll timeout (30 s), an estimate | Ops | "Backlog" below |
| Envelope 80 % | `used_ratio` at or above 0.8 | Rs 15,000 a month envelope (checkpoint 21); seed 1,500,000 paise | founder | "Spend limit" below |
| Envelope 100 % | `used_ratio` at or above 1.0 | same | founder, developer | "Spend limit" below |
| Checksum mismatch | any `fatal` event tagged `failure_class=checksum` | doc 27 section 10 | developer | "Checksum mismatch" below |
| Silent wrong `part_model` result | any member report that a proposal looked right but was wrong | no automatic signal exists | Ops, developer | "Wrong proposal reported" below |
| Image output check failures | spike in failed image runs for one model (SQL query 6) | I-01 to I-04 are not built yet (AHS-P06.7, P07.3) | developer | [provider-outage.md](provider-outage.md) |

## What to do

### Failures (geometry class)
1. Open the Sentry events and group by `error_code` and `executor_version`. One version failing after a deploy points at the deploy: see "Rollback of a bad bump".
2. `GEOMETRY_FAILED` on one spec only is a shape the engine cannot build; note the job id for the developer. Many specs failing means turn the engine off (`geometry.executor_enabled` `false`) so previews fall back to `ts-box`.
3. `LIMIT_EXCEEDED` means a piece passed the face or size caps. Nothing to change unless it is common.
4. `INTERNAL` is ours: a code fault or a missing plan version. Send the job id to the developer.

### Timeouts
1. Check the Queues page: many running and slow p95 wall time means the worker is overloaded. Lower `geometry.eval` concurrency to 1.
2. If one spec keeps timing out, it is a heavy shape; no action beyond noting the job id.
3. Changing the limit (`ai.timeouts_ms`) is a developer change: there is no staff path, and a stuck engine child is killed at the limit.

### Backlog (preview jobs waiting)
1. Queues page: the `ai` queue waiting count and the oldest wait. Preview jobs share the `ai` queue with other Tatva AI jobs.
2. If waiting keeps rising, pause previews (`geom_eval`) so other Tatva AI jobs can run, then restart the worker in Railway if running is stuck.
3. The `geom-reaper` job (maintenance queue) ends records a dead worker left running, as `TIMED_OUT`, after twice the time limit. Do not end them by hand.
4. Un-pause when the queue is back to normal. Members ask again; nothing retries by itself.

### Checksum mismatch
1. The worker keeps running (it also sends email, push and media), but every Manifold preview fails `INTERNAL` until fixed. Turn the engine off now (`geometry.executor_enabled` `false`) so previews use `ts-box` instead of failing.
2. The usual cause is a dependency change: `manifold-3d` in `apps/worker/package.json` or the lockfile moved, or the image was built with a different version.
3. Redeploy the last good worker image in Railway, or follow "Engine bump" to adopt the new build properly.
4. Never edit the pinned checksum just to make the error go away.

### Spend limit (envelope)
1. At 80 %: tell the founder; the remaining days of the month decide whether to pause `part_model`.
2. At 100 %: the gateway refuses new Tatva AI runs on its own (503 `AI_DISABLED`, paused; a repair stops as `budget`). Nothing to switch, but tell the founder. Raising the envelope (`ai.envelope_paise_month`) is a spending decision for the founder only (D-AHS-05, 07 and 14 are undecided).

### Wrong proposal reported
1. Get the run id from the member's report or support ticket (never copy their words into a ticket title).
2. Pause `part_model` if more than one report comes in a day.
3. Send the run id to the developer; the run's `ai_run_events` show each repair attempt.

### Full stop
Kill switch on, in **Tatva AI settings**. New Tatva AI calls are refused within 60 seconds; preview jobs already queued end `cancelled` when the worker picks them up; a job already running ends at its time limit. Turn it off when the cause is fixed, and write down both times.

## Engine bump (the "fork bump" of D-AHS-11, for what is installed)
Tatva runs `manifold-3d` from npm with a pinned wasm checksum, not a Sculta fork, so `cargo audit` does not apply until a Rust engine is adopted (D-AHS-11, owner: the founder).
1. Developer, on a branch: change `manifold-3d` in `apps/worker/package.json`, run `pnpm install`.
2. Update `MANIFOLD_PACKAGE_VERSION` and `MANIFOLD_WASM_SHA256` in `packages/design/src/plan/parts/executors/manifold-version.ts` (the hash of `node_modules/manifold-3d/manifold.wasm`: `shasum -a 256`). Bump `MANIFOLD_RUNNER_VERSION` if the runner's output can change. A new version means old cached previews are never reused.
3. Run the golden and abuse tests: `pnpm --filter @tatva/worker test -- src/geometry`. Every golden must match or be re-recorded with the reason written in the PR.
4. Licence check of the new version (Apache-2.0 today) and `pnpm audit --prod` for the worker.
5. Merge only with CI green; then check the start-up log line and the Queues page "Engines used" on staging.

### Rollback of a bad bump
1. Turn the engine off (`geometry.executor_enabled` `false`) at once.
2. Revert the bump commit and deploy. Old previews under the old version come back into use by themselves.
3. Turn the engine back on and watch the failure rate for an hour.

## Failure classes (R/20 section 6) and where each shows

| Class | Signal | Runbook entry |
|---|---|---|
| Geometry | worker Sentry `failure_class=geometry`; API `failure_class=geometry` when the plan checks find geometry errors | Failures, Timeouts |
| Visual | failed image runs by model (SQL query 6); the I-01 to I-04 checks are not built | [provider-outage.md](provider-outage.md) |
| Retrieval | API `failure_class=retrieval` (wrong piece named) | Wrong proposal reported |
| Prompt | API `failure_class=prompt` (schema or part rule broken after repairs) | Wrong proposal reported |
| Model | API `failure_class=model`; SQL query 6 by provider and model | [provider-outage.md](provider-outage.md) |

## Staging drill (waiting)
Needs a staging staff account and the founder's go. With a reason each time, and restoring afterwards:
1. Queue a preview of a test spec that cannot be built (a failing job). Confirm one Sentry event with the tags above, no spec text, and the Queues page counting it.
2. A developer sets `ai.timeouts_ms` `geom_eval` to 1000 on staging, then queue a heavy test spec (a timeout). Confirm `timed_out=true` in Sentry. Restore the old value.
3. Compare the median wall time of 20 previews before and after this change (proposed: at most 1 ms apart).

## Open items
- **Production kill path.** The `ai.*` controls (kill switch, pauses, envelope) change only through the console's Tatva AI settings or `POST /admin/ai/settings` with a staff session. Production has no console yet, so today a production stop needs a developer. A later part should give staff a path (console in production, or the settings command for these keys with the same Super admin rule).
- **Alert rules** above wait for the founder's yes; no rule exists in Sentry or Railway.
- **Thresholds** wait for the AHS-P10.5 measurements.
- **Image checks I-01 to I-04** are not built (AHS-P06.7, AHS-P07.3).
