import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  JOURNEY_NEEDS,
  STAGING_BASE_URL,
  StagingGuardError,
  modelCallsAllowed,
  skipReason,
  stagingBase,
  stagingOut,
  stagingPhones,
} from '../../e2e/ahs-staging-guard';

// AHS-P11.2: the staging walk's guard. It must refuse every host but the staging edge host, so the
// walk can never touch production or the public domain, and it must keep the paid journeys off
// unless the person says so. The spec itself is not run here (it needs staging).
describe('stagingBase', () => {
  it('allows only the staging edge host over https', () => {
    expect(stagingBase('https://edge-staging-32ac.up.railway.app')).toBe(STAGING_BASE_URL);
    expect(stagingBase(' https://edge-staging-32ac.up.railway.app/ ')).toBe(STAGING_BASE_URL);
  });

  it.each([
    '',
    'not a url',
    'https://tatvaenvironment.com',
    'https://app.tatvaenvironment.com',
    'https://www.tatvaenvironment.com/studio/plan',
    'https://edge-production-3bc2733e.up.railway.app',
    'https://edge-production-1.up.railway.app',
    'https://edge-admin-staging-990c.up.railway.app',
    'https://edge-staging-19d3.up.railway.app',
    'https://edge-staging-32ac.up.railway.app.evil.com',
    'https://evil.com/edge-staging-32ac.up.railway.app',
    'http://edge-staging-32ac.up.railway.app',
    'https://edge-staging-32ac.up.railway.app:8443',
    'https://user:pw@edge-staging-32ac.up.railway.app',
    'https://edge-staging-32ac.up.railway.app/api/v1',
    'https://edge-staging-32ac.up.railway.app/?a=1',
    'http://localhost:3000',
  ])('refuses %j', (url) => {
    expect(() => stagingBase(url)).toThrow(StagingGuardError);
  });

  it('never repeats the refused value in its message', () => {
    try {
      stagingBase('https://user:secretpw@edge-staging-32ac.up.railway.app');
    } catch (e) {
      expect(String((e as Error).message)).not.toContain('secretpw');
    }
  });
});

describe('stagingPhones', () => {
  it('defaults to three staging test numbers', () => {
    expect(stagingPhones(undefined)).toEqual(['9000000001', '9000000002', '9000000003']);
  });
  it('refuses a real number, a repeat and a short list', () => {
    expect(() => stagingPhones('9876543210,9000000002,9000000003')).toThrow(StagingGuardError);
    expect(() => stagingPhones('9000000001,9000000001,9000000003')).toThrow(StagingGuardError);
    expect(() => stagingPhones('9000000001,9000000002')).toThrow(StagingGuardError);
  });
});

describe('stagingOut', () => {
  it('needs an absolute folder outside the repository', () => {
    expect(stagingOut('/tmp/ahs-out', '/repo/tatva')).toBe('/tmp/ahs-out');
    expect(() => stagingOut('', '/repo/tatva')).toThrow(StagingGuardError);
    expect(() => stagingOut('out', '/repo/tatva')).toThrow(StagingGuardError);
    expect(() => stagingOut('/repo/tatva/out', '/repo/tatva')).toThrow(StagingGuardError);
    expect(() => stagingOut('/repo/tatva', '/repo/tatva')).toThrow(StagingGuardError);
  });
});

describe('skipReason', () => {
  const on = { state: 'on' };
  const all = {
    editor_3d: on,
    part_model: on,
    part_model_ai: on,
  };
  it('skips every journey when the switches cannot be read', () => {
    for (const j of Object.keys(JOURNEY_NEEDS) as (keyof typeof JOURNEY_NEEDS)[])
      expect(skipReason(j, null, { modelCalls: true })).toMatch(/could not be read/);
  });
  it('names the switches reading off (staging today: editor_3d off, part_model on)', () => {
    const staging = { part_model: on, editor_3d: { state: 'off' }, part_model_ai: undefined };
    expect(skipReason('W1', staging, { modelCalls: false })).toMatch(/editor_3d/);
    expect(skipReason('W6', staging, { modelCalls: false })).toMatch(/editor_3d/);
  });
  it('keeps the paid journeys off unless the person allows model calls', () => {
    for (const j of ['W2', 'W3', 'W4'] as const) {
      expect(skipReason(j, all, { modelCalls: false })).toMatch(/AHS_ALLOW_MODEL_CALLS=1/);
      expect(skipReason(j, all, { modelCalls: true })).toBeNull();
    }
    for (const j of ['W1', 'W5', 'W6'] as const)
      expect(skipReason(j, all, { modelCalls: false })).toBeNull();
  });
  it('W7 runs while part_model or editor_3d reads off', () => {
    expect(skipReason('W7', all, { modelCalls: false })).toMatch(/both read on/);
    expect(
      skipReason('W7', { part_model: { state: 'off' }, editor_3d: on }, { modelCalls: false }),
    ).toBeNull();
    expect(
      skipReason('W7', { part_model: on, editor_3d: { state: 'off' } }, { modelCalls: false }),
    ).toBeNull();
    expect(skipReason('W7', {}, { modelCalls: false })).toBeNull();
  });
  it('model calls need the exact value 1', () => {
    expect(modelCallsAllowed({ AHS_ALLOW_MODEL_CALLS: '1' })).toBe(true);
    expect(modelCallsAllowed({ AHS_ALLOW_MODEL_CALLS: 'true' })).toBe(false);
    expect(modelCallsAllowed({})).toBe(false);
  });
});

describe('the staging spec stays out of the default run', () => {
  const dir = fileURLToPath(new URL('../../e2e', import.meta.url));
  it('exists, is tagged by group, and is not a plan spec', () => {
    expect(readdirSync(dir)).toContain('ahs-staging.spec.ts');
    const text = readFileSync(`${dir}/ahs-staging.spec.ts`, 'utf8');
    expect(text.match(/@no-model/g)?.length).toBeGreaterThanOrEqual(4);
    expect(text.match(/@model/g)?.length).toBeGreaterThanOrEqual(3);
  });
  it('is ignored by the default projects in the config', () => {
    const cfg = readFileSync(
      fileURLToPath(new URL('../../playwright.config.ts', import.meta.url)),
      'utf8',
    );
    expect(cfg).toContain('AHS_STAGING_SPEC]');
    expect(cfg).toMatch(/AHS_STAGING_E2E === 'on'/);
  });
  it('says "Tatva AI", never a bare "AI", in the spec', () => {
    const text = readFileSync(`${dir}/ahs-staging.spec.ts`, 'utf8');
    const bare = text.split('\n').filter((l) => /\bAI\b/.test(l.replace(/Tatva AI/g, '')));
    expect(bare).toEqual([]);
  });
});
