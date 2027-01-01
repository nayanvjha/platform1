# Plan Studio regression baseline (PS-01)

`baseline.json` is the measured result of today's Plan Studio on the benchmark home, the golden
plan set (`src/plan/baseline/plan-fixtures.ts`) and three angled plans: per plan the wall, room and opening counts, the
room area in whole square millimetres, findings by severity and rule id, the status ladder, the
geometry fingerprint, and the byte length and SHA-256 of the GLB, IFC, DXF and SVG exports. No
model, network, clock or random input is used, so two runs on one commit are byte-identical. The
commit and date of a baseline are the git history of this file.

`src/plan/baseline/run-baseline.test.ts` runs in the normal design package tests on every pull
request and fails when a plan gains a finding rule, loses a wall or opening, changes its room area,
or changes an export without a reason.

`device` holds the phone timing sheet: four actions on the benchmark home, measured by hand on the low-end
Android phone. It is not compared, and a refresh keeps it. Change it only when the four are measured again.

## Comparing with another report

    PS_BASELINE_COMPARE=<file> pnpm --filter @tatva/design exec vitest run src/plan/baseline/run-baseline.test.ts

prints what changed as a plain list and exits non-zero. `PS_BASELINE_REPORT=<file>` also writes the
report with its commit, date and Node version beside the compared body; CI uploads that file.

## Changing an export on purpose

Add one line to `CHANGES.md` naming the plan id and the format, with the reason and the pull
request, for example `gen-2bhk-A dxf: dimension text moved to the outer face (PR 123)`.

## Refreshing the baseline

Only in a pull request that says why, approved by the owner of the PS series:

    PS_BASELINE_WRITE=1 pnpm --filter @tatva/design exec vitest run src/plan/baseline/run-baseline.test.ts

Then move the lines in `CHANGES.md` that the new baseline now includes to `HISTORY.md`. Thresholds for
measurement accuracy are not here: they wait for the laser-measured rooms and D-AIB-10 (folder 53).
