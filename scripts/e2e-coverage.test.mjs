import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';
import { bodyGates, evaluate, listedTests, testRuns, verdict } from './e2e-coverage.mjs';

const ts = createRequire(import.meta.url)('typescript');

const web = 'pnpm --filter @tatva/web';
const workflow = (job) => ({ jobs: { a: job } });

describe('testRuns', () => {
  it('reads each command of a step with the env of that step, and drops shard and workers', () => {
    const runs = testRuns(
      workflow({
        env: { CI: 'true' },
        steps: [
          { run: `${web} exec playwright install --with-deps chromium` },
          {
            run: `${web} e2e --shard=1/2\n${web} exec playwright test e2e/x.spec.ts --project=desktop --workers 1\n`,
            env: { SPINE_E2E: 'on' },
          },
          { run: `${web} e2e --shard=2/2`, env: { SPINE_E2E: 'on' } },
        ],
      }),
    );
    assert.deepEqual(
      runs.map((r) => r.args),
      [[], ['e2e/x.spec.ts', '--project=desktop'], []],
    );
    assert.deepEqual(runs[0].env, { CI: 'true', SPINE_E2E: 'on' });
  });

  it('reads a value set in front of a command over the env of the step', () => {
    const runs = testRuns(
      workflow({
        steps: [{ run: `${web} e2e\nMEMBER_E2E=off ${web} e2e`, env: { MEMBER_E2E: 'on' } }],
      }),
    );
    assert.deepEqual(
      runs.map((r) => r.env.MEMBER_E2E),
      ['on', 'off'],
    );
  });

  it('expands a matrix in the command and in the env', () => {
    const runs = testRuns(
      workflow({
        if: "github.event_name == 'schedule'",
        strategy: { matrix: { include: [{ p: '--project=a --project=b', s: '' }] } },
        steps: [
          {
            run: `${web} exec playwright test \${{ matrix.p }}`,
            env: { PLAN_STUDIO_SIMPLE_E2E: '${{ matrix.s }}' },
          },
        ],
      }),
    );
    assert.deepEqual(runs[0].args, ['--project=a', '--project=b']);
    assert.equal(runs[0].env.PLAN_STUDIO_SIMPLE_E2E, '');
    assert.equal(runs[0].onlyScheduled, true);
    assert.equal(runs[0].manual, false);
  });

  it('knows a job or step that only a person can start', () => {
    const manual = (jobIf, stepIf) =>
      testRuns(workflow({ if: jobIf, steps: [{ run: `${web} e2e`, if: stepIf }] }))[0].manual;
    assert.equal(manual("github.event_name == 'workflow_dispatch' && inputs.only_waiting"), true);
    assert.equal(manual(undefined, '${{ inputs.only_waiting }}'), true);
    assert.equal(manual("needs.reuse.outputs.web == 'true' && !inputs.only_waiting"), false);
    assert.equal(
      manual("github.event_name == 'schedule' || github.event_name == 'workflow_dispatch'"),
      false,
    );
  });

  it('refuses a command it cannot read, rather than ignoring it', () => {
    for (const run of [
      'cd apps/web && npx playwright test',
      `${web} exec playwright test \${{ env.X }}`,
      `${web} e2e || true`,
    ])
      assert.throws(() => testRuns(workflow({ steps: [{ run }] })), undefined, run);
  });

  it('refuses a shard that is never run', () => {
    assert.throws(
      () => testRuns(workflow({ steps: [{ run: `${web} e2e --shard=1/2` }] })),
      /shard 2\/2/,
    );
  });
});

describe('bodyGates', () => {
  const source = `
import { test } from '@playwright/test';
const on = process.env.SPINE_E2E === 'on';
test('a', async ({}, info) => {
  test.skip(info.project.name !== 'desktop', 'one run');
});
test.describe('d', () => {
  test.beforeEach(() => {
    test.skip(!on, 'spine only');
  });
  test('b', async () => {});
});
test('c', async ({ page }) => {
  const res = await page.goto('/');
  test.skip(res?.status() === 404, 'off');
});
`;
  const gates = bodyGates(ts, source);
  const skipped = (line, env, project = 'desktop') =>
    gates.some(
      (g) =>
        line >= g.from &&
        line <= g.to &&
        Boolean(evaluate(ts, g.condition, { env, project, consts: g.consts })),
    );

  it('covers the test or describe the skip sits in, using the step env and project', () => {
    assert.equal(skipped(4, {}), false);
    assert.equal(skipped(4, {}, 'mobile'), true);
    assert.equal(skipped(11, {}), true);
    assert.equal(skipped(11, { SPINE_E2E: 'on' }), false);
  });

  it('counts a test as running when the condition is only known at run time', () => {
    assert.equal(skipped(13, {}), false);
  });
});

describe('verdict', () => {
  const t = (file, runs, extra = {}) => ({ file, line: 1, runs, onlyScheduled: false, ...extra });

  it('fails a file nobody lists and a file skipped everywhere, not a partly skipped one', () => {
    const got = verdict(
      ['a.spec.ts', 'b.spec.ts', 'c.spec.ts', 'd.spec.ts'],
      [
        t('b.spec.ts', false),
        t('c.spec.ts', true, { onlyScheduled: true }),
        t('c.spec.ts', false, { line: 9 }),
        t('d.spec.ts', false),
        t('d.spec.ts', true),
      ],
      {},
    );
    assert.deepEqual(
      got.uncovered.map((u) => u.file),
      ['a.spec.ts', 'b.spec.ts'],
    );
    assert.deepEqual(got.onlyScheduled, ['c.spec.ts']);
    assert.deepEqual(got.skippedTests, ['c.spec.ts:9']);
  });

  it('names a manual-only file without failing it, and still fails a file in no job', () => {
    const got = verdict(
      ['a.spec.ts', 'b.spec.ts', 'c.spec.ts'],
      [
        t('a.spec.ts', true, { manual: true }),
        t('b.spec.ts', true),
        t('b.spec.ts', true, { line: 9, manual: true }),
      ],
      {},
    );
    assert.deepEqual(got.waiting, ['a.spec.ts']);
    assert.deepEqual(got.waitingTests, ['b.spec.ts:9']);
    assert.deepEqual(
      got.uncovered.map((u) => u.file),
      ['c.spec.ts'],
    );
  });

  it('flags an allowed entry that now runs or no longer exists', () => {
    const got = verdict(['a.spec.ts'], [t('a.spec.ts', true)], {
      'a.spec.ts': 'x',
      'gone.spec.ts': 'y',
    });
    assert.deepEqual(got.stale.sort(), ['a.spec.ts', 'gone.spec.ts']);
  });

  it('reads skipped tests from a Playwright report', () => {
    const report = {
      suites: [
        {
          suites: [
            {
              specs: [
                {
                  file: 'a.spec.ts',
                  line: 3,
                  tests: [{ projectName: 'desktop', expectedStatus: 'skipped' }],
                },
              ],
            },
          ],
        },
      ],
    };
    assert.deepEqual(listedTests(report), [
      { file: 'a.spec.ts', line: 3, project: 'desktop', skipped: true },
    ]);
  });
});
