#!/usr/bin/env node
// AHS-P11.2 (tooling for AHS-P10.5): makes the test plans the load harness needs on STAGING and
// prints the `AHS_LOAD_TARGETS` JSON. Dry run by default: without `--run` it prints what it would
// do and makes no request and no sign-in. With `--run` it signs in up to 10 staging test numbers
// (9000000xxx) and creates up to 2 plans for each: one table piece `table_1`, given a table part
// spec through `parts/apply` (the same two calls as `plan()` in apps/api/test/plan-geometry.e2e.test.ts).
//
// It reuses the host guard, the client and the sign-in of `ahs-load.mjs` (imported, not copied), so
// production, `tatvaenvironment.com`, lookalikes, http and other ports are refused the same way.
// It never prints a code, a token or a header; it prints phone numbers and plan ids only.
//
// Environment (never flags):
//   AHS_LOAD_BASE_URL     the staging API, https://edge-staging-32ac.up.railway.app/api/v1
//   OTP_TEST_CODE         the staging test sign-in code (`--run` only; never printed)
//   AHS_LOAD_SETUP_PHONES optional, comma separated staging test numbers; default 9000000001..10
//   AHS_LOAD_ALLOW_LOCAL=1  also allow a local API (tests and local checks only)
//
// Usage (from tatva-platform):
//   node scripts/ahs-load-setup.mjs --users 10 --plans 2            (dry run)
//   node scripts/ahs-load-setup.mjs --users 10 --plans 2 --run     (in an announced window)
// Flags: --users 1..10 (default 10), --plans 1..2 (default 2), --run.
// Each run creates new plans (they stay as history, like the load's own writes). Rerunning makes
// more, so keep the printed JSON in the shell only, never in the repository (it is public).
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HttpError, TEST_PHONE, UsageError, client, resolveBase, signIn } from './ahs-load.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SCENE_FILE = path.join(HERE, 'ahs-staging-plan-scene.json');
export const OBJECT_ID = 'table_1';
export const MAX_USERS = 10; // auth.otp.per_ip_hour 10 in seed 001 (same cap as ahs-load.mjs)
export const MAX_PLANS = 2;
/** Writes per plan: create, then set_part_spec. Paced under L-PLAN (60 writes per 60 s per user). */
const WRITE_GAP_MS = 1_500;
const TABLE_PARAMS = Object.freeze({ overall_width: 1200, overall_depth: 600, table_height: 750 });

export function parseArgs(argv) {
  const o = { users: MAX_USERS, plans: MAX_PLANS, run: false };
  const whole = (flag, v, max) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1 || n > max)
      throw new UsageError(`${flag} takes a whole number from 1 to ${max}.`);
    return n;
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const next = () => {
      const v = argv[(i += 1)];
      if (v === undefined) throw new UsageError(`${a} needs a value.`);
      return v;
    };
    if (a === '--run') o.run = true;
    else if (a === '--users') o.users = whole(a, next(), MAX_USERS);
    else if (a === '--plans') o.plans = whole(a, next(), MAX_PLANS);
    else if (a === '--host' || a === '--base')
      throw new UsageError('The host comes only from AHS_LOAD_BASE_URL.');
    else throw new UsageError(`Unknown argument ${a}.`);
  }
  return o;
}

/** The test numbers to use: from the environment, else 9000000001..10. Staging test numbers only. */
export function phonesFrom(env, users) {
  const raw = (env.AHS_LOAD_SETUP_PHONES ?? '').trim();
  const list = raw
    ? raw.split(',').map((p) => p.trim())
    : Array.from({ length: MAX_USERS }, (_, i) => `9000000${String(i + 1).padStart(3, '0')}`);
  for (const p of list)
    if (!TEST_PHONE.test(p)) throw new UsageError('Every phone must be a staging test number.');
  if (new Set(list).size !== list.length) throw new UsageError('A phone is listed twice.');
  if (list.length < users) throw new UsageError(`Need ${users} phones; ${list.length} given.`);
  return list.slice(0, users);
}

export function readEnv(env, opts) {
  const base = resolveBase(env.AHS_LOAD_BASE_URL, { allowLocal: env.AHS_LOAD_ALLOW_LOCAL === '1' });
  const code = env.OTP_TEST_CODE ?? '';
  if (opts.run && !code) throw new UsageError('Set OTP_TEST_CODE in this shell (never in a file).');
  return { base, code, phones: phonesFrom(env, opts.users) };
}

export function planText(opts, cfg) {
  const n = opts.users * opts.plans;
  return [
    `AHS load setup ${opts.run ? '(LIVE)' : '(dry run: nothing is sent)'}`,
    `Host: ${new URL(cfg.base).host}`,
    `Users: ${cfg.phones.length} (${cfg.phones.join(', ')}), ${opts.plans} plan(s) each = ${n} plans`,
    `Per plan: POST /plans (scene: one room, one table "${OBJECT_ID}"), then POST /plans/{id}/parts/apply (set_part_spec, family table).`,
    `Writes: ${n * 2}, at least ${WRITE_GAP_MS} ms apart per user (under L-PLAN 60 per 60 s).`,
    `Sign-ins: ${cfg.phones.length} (limit: 10 per address per hour; 3 codes per number per 15 minutes).`,
    opts.run ? '' : 'Add --run to send. The printed targets JSON holds no code and no token.',
  ]
    .filter(Boolean)
    .join('\n');
}

const sleepReal = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Makes the plans. `deps` lets the tests pass a fake fetch, sleep and scene. Returns the targets
 * (`{phone, plan_id, object_id}`). A failed call throws an HttpError that names the step, with the
 * status and error code only.
 */
export async function runSetup(opts, cfg, deps = {}) {
  const call = client(cfg.base, deps.fetchImpl ?? fetch);
  const sleep = deps.sleep ?? sleepReal;
  const scene = deps.scene ?? JSON.parse(readFileSync(SCENE_FILE, 'utf8'));
  const targets = [];
  for (const phone of cfg.phones) {
    const token = await signIn(call, phone, cfg.code);
    for (let k = 0; k < opts.plans; k += 1) {
      const made = await call(
        token,
        'POST',
        '/plans',
        { scene },
        { 'Idempotency-Key': randomUUID() },
      );
      const id = made.data?.id;
      if (made.status !== 201 || typeof id !== 'string')
        throw new HttpError(made.status, made.data?.error?.code, 'create plan');
      await sleep(WRITE_GAP_MS);
      const applied = await call(
        token,
        'POST',
        `/plans/${id}/parts/apply`,
        {
          base_version: made.data?.version ?? 1,
          object_id: OBJECT_ID,
          commands: [
            {
              type: 'set_part_spec',
              furniture_id: OBJECT_ID,
              family: 'table',
              params: TABLE_PARAMS,
            },
          ],
        },
        { 'Idempotency-Key': randomUUID() },
      );
      if (applied.status !== 200)
        throw new HttpError(applied.status, applied.data?.error?.code, 'set part spec');
      targets.push({ phone, plan_id: id, object_id: OBJECT_ID });
      await sleep(WRITE_GAP_MS);
    }
  }
  return targets;
}

export async function main(
  argv = process.argv.slice(2),
  env = process.env,
  out = console,
  deps = {},
) {
  try {
    const opts = parseArgs(argv);
    const cfg = readEnv(env, opts);
    out.log(planText(opts, cfg));
    if (!opts.run) return 0;
    const targets = await runSetup(opts, cfg, deps);
    out.log(`Made ${targets.length} plans. Keep this in the shell only (AHS_LOAD_TARGETS):`);
    out.log(JSON.stringify(targets));
    return 0;
  } catch (error) {
    if (error instanceof UsageError) {
      out.error(error.message);
      return 2;
    }
    if (error instanceof HttpError) {
      out.error(`Failed at "${error.reason ?? 'sign in'}": ${error.message}`);
      return 1;
    }
    throw error;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(await main());
