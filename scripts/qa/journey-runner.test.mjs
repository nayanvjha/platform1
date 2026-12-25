import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseYaml, validateJourney } from './journey-format.mjs';
import {
  apiHostIsStaging,
  claimHolder,
  crashFound,
  EVIDENCE_ROOT,
  jankPercent,
  runJourney,
} from './journey-runner.mjs';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const STAGING_ENV = 'EXPO_PUBLIC_API_BASE_URL=https://edge-staging-32ac.up.railway.app/api/v1\n';
const STATUS = 'live code : x\nclaimed by: QA-01\n';

function fakeIo({ status = STATUS, env = STAGING_ENV, answers = [] } = {}) {
  const calls = [];
  const asked = [];
  return {
    calls,
    asked,
    live: (a) => {
      calls.push(['live', ...a]);
      if (a[0] === 'status') return status;
      if (a[0] === 'shot') return `/captures/${a[1]}.png`;
      return '';
    },
    adb: (a) => {
      calls.push(['adb', ...a]);
      return 'Janky frames: 12 (8.50%)';
    },
    ask: async (q) => {
      asked.push(q);
      return answers.shift() ?? 'pass';
    },
    log: () => {},
    readEnv: () => env,
    save: (name) => calls.push(['save', name]),
    saveText: (name) => calls.push(['saveText', name]),
    sleep: (ms) => calls.push(['sleep', ms]),
  };
}

const sample = () => parseYaml(readFileSync(here('./journeys/sample.yaml'), 'utf8'));
const step = (o) => ({ n: 1, do: 'x', screen: 'SCR-05', expect: 'y', kind: 'observe', ...o });
const journey = (steps) => ({ id: 'T', title: 't', role: 'homeowner', steps });

test('parses the sample journey with no problems', () => {
  const j = sample();
  assert.equal(j.id, 'SAMPLE');
  assert.deepEqual(j.preconditions.switches, ['nav_v3']);
  assert.equal(j.steps.length, 3);
  assert.equal(j.steps[0].target, 'Ideas');
  assert.deepEqual(validateJourney(j), []);
});

test('refuses a step missing its screen, and bad kinds and screen ids', () => {
  const errs = validateJourney(
    journey([
      { n: 1, do: 'x', expect: 'y', kind: 'tap', target: 'A' },
      step({ n: 2, kind: 'fly', screen: 'Home' }),
    ]),
  );
  assert.ok(errs.some((e) => /step 1: missing screen/.test(e)));
  assert.ok(errs.some((e) => /step 2: kind/.test(e)));
  assert.ok(errs.some((e) => /step 2: screen must/.test(e)));
});

test('a type step that asks for a code is refused at validation', () => {
  const errs = validateJourney(
    journey([step({ kind: 'type', target: 'OTP code field', text: '1' })]),
  );
  assert.ok(errs.some((e) => /founder step/.test(e)));
});

test('the YAML subset refuses anchors and tabs with a line number', () => {
  assert.throws(() => parseYaml('a: &x 1\n'), /line 1/);
  assert.throws(() => parseYaml('a:\n\tb: 1\n'), /line 2: tabs/);
});

test('takes a screenshot before every tap (order of calls)', async () => {
  const io = fakeIo();
  await runJourney(sample(), io, { owner: 'QA-01', auto: true });
  const seq = io.calls.filter((c) => c[0] === 'live' && c[1] !== 'status').map((c) => c[1]);
  assert.deepEqual(seq, ['shot', 'tap', 'shot', 'back', 'shot']);
  const taps = io.calls.map((c, i) => (c[1] === 'tap' ? i : -1)).filter((i) => i >= 0);
  for (const t of taps)
    assert.equal(
      io.calls[t - 2][1] === 'shot' || io.calls[t - 1][1] === 'shot' ? 'ok' : 'no',
      'ok',
    );
});

test('waits for the screen to settle after a tap before the next screenshot', async () => {
  const io = fakeIo();
  await runJourney(sample(), io, { owner: 'QA-01', auto: true });
  const i = io.calls.findIndex((c) => c[1] === 'tap');
  assert.deepEqual(io.calls[i + 1], ['sleep', 1500]);
});

test('stops at a founder step and waits for the founder', async () => {
  const io = fakeIo();
  const out = await runJourney(
    journey([step({ kind: 'founder', do: 'sign in on the phone' }), step({ n: 2 })]),
    io,
    { owner: 'QA-01', auto: true },
  );
  assert.match(io.asked[0], /Founder needed: sign in on the phone/);
  assert.equal(out.results[0].outcome, 'founder');
  assert.ok(!io.calls.some((c) => c[1] === 'shot' && io.asked.length === 0));
});

for (const word of ['Pay', 'Subscribe', 'Buy now', 'Purchase']) {
  test(`never taps a control labelled "${word}"`, async () => {
    const io = fakeIo();
    const out = await runJourney(journey([step({ kind: 'tap', target: word })]), io, {
      owner: 'QA-01',
      auto: true,
    });
    assert.equal(out.stopped, 'payment');
    assert.ok(!io.calls.some((c) => c[1] === 'tap'));
  });
}

test('refuses a phone claimed by another session', async () => {
  const io = fakeIo({ status: 'claimed by: someone-else\n' });
  await assert.rejects(runJourney(sample(), io, { owner: 'QA-01' }), /claimed by someone-else/);
  assert.equal(claimHolder('claimed by: (nobody)'), null);
});

test('refuses to run unless the live app talks to staging', async () => {
  const io = fakeIo({ env: 'EXPO_PUBLIC_API_BASE_URL=https://api.tatvaenvironment.com/api/v1\n' });
  await assert.rejects(runJourney(sample(), io, { owner: 'QA-01' }), /not pointed at staging/);
  assert.equal(apiHostIsStaging(STAGING_ENV), true);
  assert.equal(apiHostIsStaging(''), false);
});

test('offline steps put "offline" in the screenshot name and restore the network', async () => {
  const io = fakeIo();
  await runJourney(journey([step({ network: 'offline', evidence: 'kept' })]), io, {
    owner: 'QA-01',
    auto: true,
  });
  assert.ok(io.calls.some((c) => c[1] === 'shot' && /01-kept-offline$/.test(c[2])));
  const adb = io.calls.filter((c) => c[0] === 'adb').map((c) => c.at(-1));
  assert.deepEqual(adb, ['enable', 'disable']);
});

test('reads janky frames from gfxinfo text', () => {
  assert.equal(jankPercent('Total frames rendered: 400\nJanky frames: 34 (8.50%)\n'), 8.5);
  assert.equal(jankPercent('nothing'), null);
});

test('a fatal line in the logs fails the run', () => {
  assert.equal(crashFound('12-18 13:00 E/AndroidRuntime: FATAL EXCEPTION: main\n').length, 1);
  assert.equal(crashFound('12-18 13:00 I/ReactNativeJS: fine\n').length, 0);
});

/**
 * The real command line, with no phone: `adb` and `tatva-live` are stubs, the only tools on its
 * PATH besides the system ones; the live app's .env is answered from memory; evidence goes to a
 * temp folder. `fatalIn` names which log the stubs put the fatal line in.
 */
async function runCommand(fatalIn) {
  const dir = mkdtempSync(join(tmpdir(), 'qa01-'));
  const fatal = "echo '12-18 13:00 E/AndroidRuntime: FATAL EXCEPTION: main'";
  const stub = (name, body) => {
    writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(dir, name), 0o755);
  };
  stub('adb', `[ "$*" = "logcat -b crash" ] && ${fatalIn === 'logcat' ? fatal : 'true'}\nexit 0`);
  stub(
    'tatva-live',
    `case "$1" in
status) echo 'claimed by: (nobody)' ;;
logs) ${fatalIn === 'logs' ? fatal : "echo 'I/ReactNativeJS: fine'"} ;;
esac`,
  );
  writeFileSync(
    join(dir, 'env.cjs'),
    `const fs = require('node:fs');
const live = (p) => String(p).endsWith('.wt-live/apps/mobile/.env');
const { existsSync, readFileSync } = fs;
fs.existsSync = (p) => live(p) || existsSync(p);
fs.readFileSync = (p, o) => (live(p) ? ${JSON.stringify(STAGING_ENV)} : readFileSync(p, o));
require('node:module').syncBuiltinESMExports();
`,
  );
  writeFileSync(
    join(dir, 'j.yaml'),
    `id: T
title: one look
role: homeowner
steps:
  - n: 1
    do: Look at Home
    screen: SCR-05
    expect: Home is showing
    kind: observe
`,
  );
  const child = spawn(
    process.execPath,
    [
      '--require',
      join(dir, 'env.cjs'),
      here('./journey-runner.mjs'),
      join(dir, 'j.yaml'),
      '--evidence',
      relative(EVIDENCE_ROOT, join(dir, 'evidence')),
    ],
    { env: { PATH: [dir, '/usr/bin', '/bin'].join(delimiter) } },
  );
  let output = '';
  child.stdout.on('data', (d) => (output += d));
  child.stderr.on('data', (d) => (output += d));
  // The runner queues an early answer. For logcat it is held until the runner has written the
  // stub's line to its crash log, so a slow machine cannot finish before the line arrives.
  const crashLog = join(dir, 'evidence', 'crash-T.txt');
  const arrived = () => existsSync(crashLog) && /FATAL/.test(readFileSync(crashLog, 'utf8'));
  const poll = setInterval(() => {
    if (fatalIn === 'logcat' && !arrived()) return;
    clearInterval(poll);
    child.stdin.end('pass\n');
  }, 20);
  const deadline = setTimeout(() => child.kill(), 30_000);
  const code = await new Promise((r) => child.on('close', r));
  clearInterval(poll);
  clearTimeout(deadline);
  rmSync(dir, { recursive: true, force: true });
  return { code, output };
}

test('a clean run of the command ends with exit 0 (control for QA-01 AC-6)', async () => {
  const { code, output } = await runCommand(null);
  assert.equal(code, 0, output);
  assert.match(output, /1 steps, 0 failed, 0 fatal log lines/);
});

for (const source of ['logs', 'logcat']) {
  test(`an injected fatal line in ${source} ends the run as failed (QA-01 AC-6)`, async () => {
    const { code, output } = await runCommand(source);
    assert.equal(code, 1, output);
    // The step itself passed: only the fatal line failed the run.
    assert.match(output, /1 steps, 0 failed, 1 fatal log lines/);
    assert.match(output, /FAIL: fatal exception in the logs/);
  });
}
