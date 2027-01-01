// PS-01 FR-6: which suites a pull request runs, from the paths it changes. Runs the real rule out of
// .github/workflows/ci.yml with a stub `git`; nothing is sent anywhere. Needs bash and jq.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const CI = readFileSync(
  fileURLToPath(new URL('../.github/workflows/ci.yml', import.meta.url)),
  'utf8',
);

/** The `run: |` block of the step with this id, without its indent. */
function runBlock(id) {
  const lines = CI.split('\n');
  const from = lines.findIndex((l) => l.trim() === `- id: ${id}`);
  const run = lines.findIndex((l, i) => i > from && l.trim() === 'run: |');
  assert.ok(from >= 0 && run > from, `no step ${id} in ci.yml`);
  const indent = lines[run].search(/\S/) + 2;
  const body = [];
  for (const l of lines.slice(run + 1)) {
    if (l.trim() && l.search(/\S/) < indent) break;
    body.push(l.slice(indent));
  }
  return body.join('\n');
}

function areas(changed) {
  const dir = mkdtempSync(join(tmpdir(), 'ci-paths-'));
  try {
    writeFileSync(join(dir, 'changed'), `${changed.join('\n')}\n`);
    writeFileSync(join(dir, 'git'), `#!/bin/sh\ncat "${join(dir, 'changed')}"\n`);
    chmodSync(join(dir, 'git'), 0o755);
    writeFileSync(join(dir, 'out'), '');
    execFileSync('bash', ['-e', '-c', runBlock('areas')], {
      env: {
        PATH: `${dir}:${process.env.PATH}`,
        EVENT: 'pull_request',
        DRAFT: 'false',
        GITHUB_OUTPUT: join(dir, 'out'),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const out = Object.fromEntries(
      readFileSync(join(dir, 'out'), 'utf8')
        .trim()
        .split('\n')
        .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
    );
    return { ...out, groups: JSON.parse(out.groups).map((g) => g.group) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('a change to the plan exports also runs the design group, where the baseline is compared', () => {
  const out = areas(['apps/worker/src/exports/geom-export.ts']);
  assert.deepEqual(out.groups, ['worker-1', 'worker-2', 'design']);
  assert.equal(out.full, 'false');
});

test('the baseline comparison and its report run in the design group', () => {
  const at = CI.indexOf('- name: Plan Studio baseline report (PS-01)');
  const step = CI.slice(at, CI.indexOf('- name: Upload the export consistency report', at));
  assert.ok(at > 0);
  assert.equal(step.match(/matrix\.group == 'design'/g).length, 2);
  assert.match(step, /run-baseline\.test\.ts/);
  assert.match(step, /plan-baseline-report\.json/);
});

test('every other path keeps the suites it had', () => {
  assert.deepEqual(areas(['apps/worker/src/main.ts']).groups, ['worker-1', 'worker-2']);
  assert.deepEqual(areas(['apps/mobile/src/lib/a.ts']).groups, ['mobile']);
  assert.deepEqual(areas(['apps/web/src/a.ts']).groups, ['rest']);
  assert.deepEqual(areas(['docs/a.md']).groups, []);
  // The plan engine and its contract are packages: they run everything, the design group included.
  for (const f of ['packages/design/src/plan/a.ts', 'packages/contracts/src/plan.ts']) {
    const out = areas([f]);
    assert.equal(out.full, 'true');
    assert.ok(out.groups.includes('design'));
  }
});
