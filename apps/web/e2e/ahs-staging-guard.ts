import { existsSync } from 'node:fs';
import path from 'node:path';

/**
 * AHS-P11.2: the guard and the settings of the staging walk (`ahs-staging.spec.ts`). Plain
 * functions with no Playwright import, so the playwright config can call them at load time and a
 * unit test (src/lib/ahs-staging-guard.test.ts) can check them. Nothing here reads a secret into a
 * message: a refusal names the rule, never the value it refused.
 *
 * The staging edge host serves the web app and the API on one address (Caddy; docs/deploy.md), so
 * the one allowed base URL is both "the staging web host" and "the staging API host". The public
 * domain (tatvaenvironment.com and every subdomain, app.tatvaenvironment.com included) and every
 * production host are refused by name before the allow-list is even consulted.
 */
export const STAGING_WEB_HOST = 'edge-staging-32ac.up.railway.app';
export const STAGING_BASE_URL = `https://${STAGING_WEB_HOST}`;
const REFUSED_HOSTS = ['edge-production-3bc2733e.up.railway.app', 'tatvaenvironment.com'];
const TEST_PHONE = /^9000000\d{3}$/;
/** The three projects, in the order the test numbers are handed out. */
export const AHS_STAGING_PROJECTS = [
  'ahs-staging-desktop',
  'ahs-staging-tablet',
  'ahs-staging-phone',
];

export class StagingGuardError extends Error {}

/** The base URL, or a StagingGuardError. Only the staging edge host over https, nothing else. */
export function stagingBase(raw: string | undefined): string {
  const text = (raw ?? '').trim();
  if (!text) throw new StagingGuardError('Set AHS_STAGING_BASE_URL to the staging web address.');
  let u: URL;
  try {
    u = new URL(text);
  } catch {
    throw new StagingGuardError('AHS_STAGING_BASE_URL is not a URL.');
  }
  const host = u.hostname.toLowerCase();
  if (
    host.includes('production') ||
    REFUSED_HOSTS.some((p) => host === p || host.endsWith(`.${p}`))
  )
    throw new StagingGuardError('Production and the public domain are never allowed.');
  if (u.username || u.password)
    throw new StagingGuardError('No user name or password in the address.');
  if (u.search || u.hash) throw new StagingGuardError('No query or fragment in the address.');
  if (u.pathname.replace(/\/+$/, '') !== '')
    throw new StagingGuardError('The address must have no path.');
  if (host !== STAGING_WEB_HOST || u.protocol !== 'https:' || u.port)
    throw new StagingGuardError(`Only https://${STAGING_WEB_HOST} (port 443) is allowed.`);
  return STAGING_BASE_URL;
}

/**
 * The test numbers, one per project (desktop, tablet, phone), so no two projects share a session
 * and each number stays under 3 codes per 15 minutes. Staging test numbers only (9000000xxx).
 */
export function stagingPhones(raw: string | undefined): string[] {
  const list = (raw ?? '9000000001,9000000002,9000000003').split(',').map((p) => p.trim());
  if (list.length < AHS_STAGING_PROJECTS.length)
    throw new StagingGuardError('AHS_STAGING_PHONES needs three staging test numbers.');
  for (const p of list)
    if (!TEST_PHONE.test(p))
      throw new StagingGuardError(
        'Every number in AHS_STAGING_PHONES must be a staging test number.',
      );
  if (new Set(list).size !== list.length)
    throw new StagingGuardError('AHS_STAGING_PHONES lists a number twice.');
  return list;
}

/** The repository root: the nearest folder at or above `from` that holds pnpm-workspace.yaml. */
export function repoRootFrom(from: string): string {
  let dir = path.resolve(from);
  for (;;) {
    if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) throw new StagingGuardError('Cannot find the repository root.');
    dir = up;
  }
}

/** The output folder (screenshots, console records): required, absolute, outside the repository. */
export function stagingOut(raw: string | undefined, repoRoot: string): string {
  const text = (raw ?? '').trim();
  if (!text) throw new StagingGuardError('Set AHS_STAGING_OUT to a folder outside the repository.');
  if (!path.isAbsolute(text))
    throw new StagingGuardError('AHS_STAGING_OUT must be an absolute path.');
  const rel = path.relative(repoRoot, path.resolve(text));
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)))
    throw new StagingGuardError('AHS_STAGING_OUT must be outside the repository (it is public).');
  return path.resolve(text);
}

/** True when the person asked for Tatva AI model calls (the @model journeys; they cost money). */
export const modelCallsAllowed = (env: Record<string, string | undefined>): boolean =>
  env.AHS_ALLOW_MODEL_CALLS === '1';

/** The settings of a staging walk, read once from the environment (the config and the spec). */
export function stagingSettings(env: Record<string, string | undefined>, repoRoot: string) {
  return {
    base: stagingBase(env.AHS_STAGING_BASE_URL),
    phones: stagingPhones(env.AHS_STAGING_PHONES),
    out: stagingOut(env.AHS_STAGING_OUT, repoRoot),
    code: env.OTP_TEST_CODE ?? '',
    modelCalls: modelCallsAllowed(env),
  };
}

/** The flag ids a journey needs, by journey. A journey skips when any reads other than on. */
export const JOURNEY_NEEDS = {
  W1: ['editor_3d', 'part_model'],
  W2: ['editor_3d', 'part_model', 'part_model_ai'],
  W3: ['editor_3d', 'part_model', 'part_model_ai'],
  W4: ['editor_3d', 'part_model', 'part_model_ai'],
  W5: ['editor_3d', 'part_model'],
  W6: ['editor_3d'],
  W7: [],
} as const;
export type Journey = keyof typeof JOURNEY_NEEDS;

export type FlagReadout = Record<string, { state?: string } | undefined>;

/** The reason to skip a journey, or null to run it. `flags` is `GET /app/features` `.flags`. */
export function skipReason(
  journey: Journey,
  flags: FlagReadout | null,
  opts: { modelCalls: boolean },
): string | null {
  if (!flags) return 'GET /api/v1/app/features could not be read, so the switches are unknown.';
  const state = (id: string) => flags[id]?.state ?? 'off';
  if (journey === 'W7') {
    // W7 walks a switched-off state: part_model off (routes and piece screens gone) or editor_3d
    // off (no 3D editor). With both on there is nothing gone to see.
    return state('part_model') === 'on' && state('editor_3d') === 'on'
      ? 'W7 walks a switch-off state; part_model and editor_3d both read on, so nothing is gone.'
      : null;
  }
  const off = JOURNEY_NEEDS[journey].filter((id) => state(id) !== 'on');
  if (off.length) return `Switch(es) reading off on staging: ${off.join(', ')}.`;
  if (['W2', 'W3', 'W4'].includes(journey) && !opts.modelCalls)
    return 'Calls live Tatva AI (paid). Set AHS_ALLOW_MODEL_CALLS=1 to run it.';
  return null;
}
