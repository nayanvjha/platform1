import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  MAX_PLANS,
  MAX_USERS,
  OBJECT_ID,
  SCENE_FILE,
  main,
  parseArgs,
  phonesFrom,
  readEnv,
  runSetup,
} from './ahs-load-setup.mjs';
import { UsageError } from './ahs-load.mjs';

const BASE = 'https://edge-staging-32ac.up.railway.app/api/v1';
const ENV = { AHS_LOAD_BASE_URL: BASE, OTP_TEST_CODE: '424242' };
const sink = () => {
  const lines = [];
  const errors = [];
  return { lines, errors, log: (s) => lines.push(s), error: (s) => errors.push(s) };
};

/** A fake API: sign-in, plan create, part apply. `fail` names a step to answer an error on. */
function fakeApi({ fail = null } = {}) {
  const calls = [];
  let n = 0;
  const fetchImpl = async (url, init) => {
    const u = new URL(url);
    const method = init.method;
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({
      method,
      path: u.pathname,
      body,
      auth: init.headers.Authorization,
      redirect: init.redirect,
    });
    const json = (status, data) => ({ status, json: async () => data });
    if (u.pathname.endsWith('/auth/otp/request')) return json(202, {});
    if (u.pathname.endsWith('/auth/otp/verify'))
      return json(200, { session: { token: `tok-${body.phone}` } });
    if (u.pathname.endsWith('/api/v1/plans') && method === 'POST') {
      if (fail === 'create') return json(500, { error: { code: 'INTERNAL' } });
      n += 1;
      return json(201, {
        id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
        version: 1,
      });
    }
    if (u.pathname.endsWith('/parts/apply')) {
      if (fail === 'apply') return json(409, { error: { code: 'VERSION_CONFLICT' } });
      return json(200, { version: 2 });
    }
    return json(404, {});
  };
  return { fetchImpl, calls };
}
const noSleep = async () => {};

test('flags: defaults, bounds, and no host flag', () => {
  assert.deepEqual(parseArgs([]), { users: MAX_USERS, plans: MAX_PLANS, run: false });
  assert.deepEqual(parseArgs(['--users', '3', '--plans', '1', '--run']), {
    users: 3,
    plans: 1,
    run: true,
  });
  for (const bad of [
    ['--users', '11'],
    ['--users', '0'],
    ['--plans', '3'],
    ['--plans', '1.5'],
    ['--users'],
  ])
    assert.throws(() => parseArgs(bad), UsageError);
  assert.throws(() => parseArgs(['--host', 'x']), /AHS_LOAD_BASE_URL/);
  assert.throws(() => parseArgs(['--nope']), /Unknown argument/);
});

test('phones: default test numbers, env list, refusal of real numbers and repeats', () => {
  assert.deepEqual(phonesFrom({}, 3), ['9000000001', '9000000002', '9000000003']);
  assert.deepEqual(phonesFrom({ AHS_LOAD_SETUP_PHONES: '9000000005, 9000000006' }, 2), [
    '9000000005',
    '9000000006',
  ]);
  assert.throws(
    () => phonesFrom({ AHS_LOAD_SETUP_PHONES: '9876543210' }, 1),
    /staging test number/,
  );
  assert.throws(() => phonesFrom({ AHS_LOAD_SETUP_PHONES: '9000000001,9000000001' }, 1), /twice/);
  assert.throws(() => phonesFrom({ AHS_LOAD_SETUP_PHONES: '9000000001' }, 2), /Need 2 phones/);
});

test('host guard is the harness guard: production and lookalikes are refused', () => {
  for (const url of [
    'https://edge-production-3bc2733e.up.railway.app/api/v1',
    'https://app.tatvaenvironment.com/api/v1',
    'https://tatvaenvironment.com',
    'https://edge-staging-32ac.up.railway.app.evil.com/api/v1',
    'http://edge-staging-32ac.up.railway.app/api/v1',
    'https://edge-staging-32ac.up.railway.app:8443/api/v1',
    '',
  ])
    assert.throws(
      () => readEnv({ ...ENV, AHS_LOAD_BASE_URL: url }, { users: 1, plans: 1, run: false }),
      UsageError,
      url,
    );
});

test('a dry run prints the plan, sends nothing and needs no code', async () => {
  const out = sink();
  const fetchImpl = async () => {
    throw new Error('no request in a dry run');
  };
  const code = await main(['--users', '2', '--plans', '2'], { AHS_LOAD_BASE_URL: BASE }, out, {
    fetchImpl,
  });
  assert.equal(code, 0);
  assert.match(out.lines[0], /dry run/);
  assert.match(out.lines.join('\n'), /4 plans/);
});

test('--run without the code is a usage error', async () => {
  const out = sink();
  const code = await main(['--run', '--users', '1'], { AHS_LOAD_BASE_URL: BASE }, out);
  assert.equal(code, 2);
  assert.match(out.errors[0], /OTP_TEST_CODE/);
});

test('--run: signs in once per user, makes plans, prints targets with no code or token', async () => {
  const api = fakeApi();
  const out = sink();
  const code = await main(['--run', '--users', '2', '--plans', '2'], ENV, out, {
    fetchImpl: api.fetchImpl,
    sleep: noSleep,
  });
  assert.equal(code, 0);
  assert.doesNotMatch(out.lines.join('\n'), /424242|tok-/);
  const targets = JSON.parse(out.lines.at(-1));
  assert.equal(targets.length, 4);
  assert.deepEqual(
    targets.map((t) => t.phone),
    ['9000000001', '9000000001', '9000000002', '9000000002'],
  );
  assert.ok(targets.every((t) => t.object_id === OBJECT_ID));
  assert.equal(new Set(targets.map((t) => t.plan_id)).size, 4);
  assert.equal(api.calls.filter((c) => c.path.endsWith('/auth/otp/verify')).length, 2);
  assert.ok(api.calls.every((c) => c.redirect === 'manual'));
  assert.ok(api.calls.every((c) => c.path.startsWith('/api/v1/')));
  const apply = api.calls.find((c) => c.path.endsWith('/parts/apply'));
  assert.equal(apply.body.commands[0].type, 'set_part_spec');
  assert.equal(apply.body.commands[0].family, 'table');
  assert.equal(apply.body.object_id, OBJECT_ID);
  assert.equal(apply.body.base_version, 1);
  assert.equal(apply.auth, 'Bearer tok-9000000001');
});

test('the scene sent holds the table the harness edits', () => {
  const scene = JSON.parse(readFileSync(SCENE_FILE, 'utf8'));
  const table = scene.furniture.find((f) => f.id === OBJECT_ID);
  assert.ok(table);
  assert.equal(scene.schema, 'plan-2');
  assert.equal(table.level_id, scene.levels[0].id);
  assert.equal(scene.rooms.length, 1);
});

test('a failed step stops the run and names the step, with no secret', async () => {
  for (const [fail, step] of [
    ['create', 'create plan'],
    ['apply', 'set part spec'],
  ]) {
    const out = sink();
    const api = fakeApi({ fail });
    const code = await main(['--run', '--users', '1', '--plans', '1'], ENV, out, {
      fetchImpl: api.fetchImpl,
      sleep: noSleep,
    });
    assert.equal(code, 1);
    assert.match(out.errors[0], new RegExp(step));
    assert.doesNotMatch(out.errors.join(' '), /424242|tok-/);
  }
});

test('runSetup paces writes with the injected sleep', async () => {
  const api = fakeApi();
  const gaps = [];
  const targets = await runSetup(
    { users: 1, plans: 2, run: true },
    { base: BASE, code: '1', phones: ['9000000001'] },
    { fetchImpl: api.fetchImpl, sleep: async (ms) => gaps.push(ms) },
  );
  assert.equal(targets.length, 2);
  assert.equal(gaps.length, 4);
  assert.ok(gaps.every((g) => g >= 1000));
});
