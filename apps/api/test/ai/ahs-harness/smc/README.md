# SMC suites on the harness (SMC-27)

These suites measure the Studio, moodboard and community metrics. They use the same harness as AHS-P10.3 (one folder above). There is no second runner.

- Metric list and file shapes: `SMC_METRICS`, `SmcBaseline` and `SmcGradedQueries` in `packages/contracts/src/ahs-harness.ts`.
- Scorers: `packages/design/src/smc-bench.ts`, each tested against numbers worked out by hand.
- Report: `scripts/smc-bench-report.mjs` joins the suites of one run.

## Two kinds of metric

- **Hard rules** must be exactly zero, for example edits lost on a reload. A broken hard rule fails the build.
- **Measured values** are only reported. The founder records gate values after a baseline (D-SMC-09). Nothing here writes one.

A metric that cannot be measured is listed as absent with the reason. It is never written as zero.

## What can be measured today

| Suite | Where | Needs |
|---|---|---|
| Editor: key to paint, save lag, edits lost on reload | `apps/web/e2e/smc-bench.spec.ts` | Web build, stub API |
| Screens: serious axe violations, pictures at three widths | the same file | Web build, stub API |
| Export: time per page, output size | `apps/worker/test/smc-bench-export.test.ts` | Test database |

Everything else waits for a part that is not on main, a set that people must write, or a person with a phone. `scripts/smc-bench-report.mjs` holds each reason.

## Running it

```
pnpm turbo run build --filter=@tatva/web --filter=@tatva/realtime --filter='@tatva/worker^...'
SMC_BENCH=on CANVAS_E2E=on SMC_BENCH_OUT=/path/out pnpm --filter @tatva/web exec playwright test e2e/smc-bench.spec.ts --project=desktop --workers=1
SMC_BENCH_OUT=/path/out pnpm --filter @tatva/worker exec vitest run test/smc-bench-export.test.ts
node scripts/smc-bench-report.mjs /path/out "environment in words"
```

The report writes `baseline.json` and `baseline.md` in that folder. Keep the folder outside the repository.

Timings depend on the computer. Compare runs only from the same environment.

## What people must supply: the graded search set

`graded-queries.json` is the empty form. Doc 12 asks for 100 queries, interior only, graded by two people.

- Write queries as a homeowner would type them.
- Each person grades alone, then both lists are joined. Grades: 0 not relevant, 1 related, 2 relevant, 3 exactly it.
- Put one grade per person, in the order of `graders`.
- The repository is public. Name each grader only as they agree to be published.
- Do not let Tatva AI, or any other model, write or grade the set.

The search suite is written when the set exists. Until then its two metrics are listed as absent.
