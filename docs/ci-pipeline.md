# How CI decides what to run (18 Dec 2026)

The workflow is `.github/workflows/ci.yml`. Every run starts with two small jobs: **reuse a
verified PR result** (which also plans the run) and **secret scan and workflow lint** (always).

## Pull requests

A pull request runs the suites its changed paths can reach (compared with its base):

| Changed path                                                   | Runs                                                                                                          |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `apps/mobile/`                                                 | mobile tests                                                                                                  |
| `apps/worker/`                                                 | worker tests (two halves), real API flows                                                                     |
| `apps/api/`                                                    | API tests (8 shards), real API flows, Tatva AI evaluation                                                     |
| `apps/web/`                                                    | web smoke (2 runners), Plan Studio, 3D editor (3 runners), canvas, real API flows, web and the other packages |
| `apps/realtime/`                                               | canvas, web and the other packages                                                                            |
| `docs/`, any `*.md`                                            | secret scan, workflow lint, format and copy checks                                                            |
| anything else (packages, scripts, config, CI, infra, lockfile) | everything                                                                                                    |

Format checks the changed files on a partial run and the whole repository on a full run. Only a
full PR run records the tree it tested (artifact `tested-tree`).

## Pushes to main

A push skips the heavy jobs only when the merged PR's last fully green run, for its final commit,
recorded exactly the same source tree (code, workflows and lockfile). Otherwise everything runs.
The secret scan and workflow lint always run. A nightly full run (21:30 UTC) and manual runs
always run everything and refresh main's Turborepo cache, which only main saves.

## Deploys

Railway deploys staging and production from main once CI passes. Watch paths (`docs/deploy.md`)
skip deploys for pushes that change only docs, Markdown or CI files.
