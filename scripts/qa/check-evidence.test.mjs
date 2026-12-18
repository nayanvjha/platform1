import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkEvidence } from './check-evidence.mjs';

const RESULT = `# RESULT
- Device: RMX3782, dev app 0.4.0
- Commit: abc1234
- PR: 999

## Criteria
| Criterion | Threshold | Measured | How measured | Result |
|---|---|---|---|---|
| AC-1 | 3 of 3 | 3 of 3 | runner order | pass |

Files: \`01-home-before-tap.png\`, \`logs-sample.txt\`.
`;

function folder(files) {
  const dir = mkdtempSync(join(tmpdir(), 'qa01-ev-'));
  for (const [n, body] of Object.entries(files)) writeFileSync(join(dir, n), body);
  return dir;
}
const good = () => ({
  'RESULT.md': RESULT,
  '01-home-before-tap.png': 'png',
  'logs-sample.txt': 'fine',
});

test('a good folder passes', () => {
  const dir = folder(good());
  try {
    assert.deepEqual(checkEvidence(dir), []);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('a folder missing a named file fails', () => {
  const f = good();
  delete f['logs-sample.txt'];
  const dir = folder(f);
  try {
    assert.ok(checkEvidence(dir).some((p) => /names logs-sample.txt/.test(p)));
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('a token-like string fails', () => {
  const dir = folder({
    ...good(),
    'logs-sample.txt': `auth ${['eyJ' + 'hbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjM0NTYifQ', 'abcdefghijklmnop'].join('.')}`,
  });
  try {
    assert.ok(checkEvidence(dir).some((p) => /secret-like/.test(p)));
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('a badly named screenshot and an empty criterion fail', () => {
  const dir = folder({
    ...good(),
    'Screenshot 1.png': 'x',
    'RESULT.md': RESULT.replace('| 3 of 3 | runner', '| TBD | runner'),
  });
  try {
    const p = checkEvidence(dir);
    assert.ok(p.some((x) => /does not match/.test(x)));
    assert.ok(p.some((x) => /empty or TBD/.test(x)));
  } finally {
    rmSync(dir, { recursive: true });
  }
});
