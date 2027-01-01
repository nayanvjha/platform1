import {
  FEATURE_FLAGS,
  FLAGS_BUILD_0_4_0_READS,
  FLAGS_OLD_BUILDS_READ,
  type FeatureNeed,
} from '@tatva/contracts';
import { describe, expect, it, vi } from 'vitest';
import type { Env } from '../../config/env';
import { FeatureFlagsService, KEYED_PROVIDERS } from './feature-flags.service';

/**
 * ARD 03B: the console's provider rows and `needs.ai_key` with each key present or absent. The
 * settings and the database are stubbed (no harness): routes and providers as seed 055 leaves them.
 */

const routes = {
  room_redesign: {
    primary: 'gemini',
    model_id: 'gemini-nano-banana-2.1',
    region: 'global',
    fallback: 'openai-image',
    fallback_model_id: 'gpt-image-2',
  },
  room_edit: {
    primary: 'openai-image',
    model_id: 'gpt-image-2',
    region: 'global',
    fallback: 'gemini',
    fallback_model_id: 'gemini-nano-banana-2.1',
  },
  room_segment: { primary: 'fal', model_id: 'fal-ai/sam-3/image', region: 'global' },
};
const providers = {
  gemini: { enabled: true },
  anthropic: { enabled: true },
  'openai-image': { enabled: true },
  fal: { enabled: true },
};

function service(keys: Partial<Env>, more: Record<string, unknown> = {}) {
  const raw: Record<string, unknown> = {
    'ai.routes': routes,
    'ai.providers': providers,
    ...more,
  };
  const settings = {
    raw: (k: string) => Promise.resolve(raw[k]),
    getOptional: (k: string) => Promise.resolve(raw[k]),
    flagOverrides: () => Promise.resolve({}),
  };
  const db = { sql: () => Promise.resolve([]) };
  return new FeatureFlagsService(
    settings as never,
    { APP_ENV: 'staging', ...keys } as Env,
    db as never,
  );
}

const row = async (keys: Partial<Env>, name: string) =>
  (await service(keys).forConsole()).providers.find((p) => p.name === name);

describe('provider rows (ARD 03B, D.3)', () => {
  it('keeps the old openai row and adds openai-image and fal', () => {
    expect(KEYED_PROVIDERS.map((p) => p.name)).toEqual([
      'anthropic',
      'anthropic-testers',
      'gemini',
      'openai',
      'openai-image',
      'fal',
    ]);
  });

  it('with no keys: openai-image and fal are built, not configured, not allowed here', async () => {
    expect(await row({}, 'openai-image')).toEqual({
      name: 'openai-image',
      key_configured: false,
      adapter_built: true,
      allowed_here: false,
      enabled_in_settings: true,
      used_by: ['room_edit', 'room_redesign'],
    });
    expect(await row({}, 'fal')).toEqual({
      name: 'fal',
      key_configured: false,
      adapter_built: true,
      allowed_here: false,
      enabled_in_settings: true,
      used_by: ['room_segment'],
    });
    expect(await row({}, 'openai')).toMatchObject({ key_configured: false, adapter_built: false });
    expect((await service({}).forConsole()).needs.ai_key).toBe(false);
  });

  it('with OPENAI_API_KEY: openai-image configured and allowed; the old openai row reports the key too', async () => {
    expect(await row({ OPENAI_API_KEY: 'k' }, 'openai-image')).toMatchObject({
      key_configured: true,
      allowed_here: true,
    });
    expect(await row({ OPENAI_API_KEY: 'k' }, 'openai')).toMatchObject({
      key_configured: true,
      adapter_built: false,
    });
    expect((await service({ OPENAI_API_KEY: 'k' }).forConsole()).needs.ai_key).toBe(true);
  });

  it('with FAL_KEY: fal configured and allowed; ai_key true', async () => {
    expect(await row({ FAL_KEY: 'k' }, 'fal')).toMatchObject({
      key_configured: true,
      allowed_here: true,
    });
    expect((await service({ FAL_KEY: 'k' }).forConsole()).needs.ai_key).toBe(true);
  });

  it('each key shows only its own adapter as configured', async () => {
    for (const [key, name] of [
      ['ANTHROPIC_API_KEY', 'anthropic'],
      ['ANTHROPIC_TESTER_API_KEY', 'anthropic-testers'],
      ['GEMINI_API_KEY', 'gemini'],
      ['OPENAI_API_KEY', 'openai-image'],
      ['FAL_KEY', 'fal'],
    ] as const) {
      const rows = (await service({ [key]: 'k' }).forConsole()).providers;
      const configured = rows
        .filter((r) => r.key_configured === true && r.adapter_built)
        .map((r) => r.name);
      expect(configured).toEqual([name]);
    }
  });
});

describe('the image tools are set up by the capability they run on', () => {
  const on = { enabled: true };
  const more = {
    'features.ai': on,
    'features.image_generate': on,
    'features.image_edit': on,
    'features.image_upscale': on,
    'ai.capabilities': { image_generate: true, room_edit: true },
    'ai.routes': {
      ...routes,
      image_generate: { primary: 'gemini', model_id: 'gemini-nano-banana-2.1', region: 'global' },
    },
  };
  const state = async (keys: Partial<Env>, id: string) =>
    (await service(keys, more).forApp(true)).flags[id as 'ai']?.state;

  it('a picture from words is on with a key its route can use, and says not set up without', async () => {
    expect(await state({ GEMINI_API_KEY: 'k' }, 'image_generate')).toBe('on');
    expect(await state({}, 'image_generate')).toBe('not_set_up');
  });

  it('a part edit follows the room_edit route, so another provider key does not set it up', async () => {
    expect(await state({ OPENAI_API_KEY: 'k' }, 'image_edit')).toBe('on');
    expect(await state({ GEMINI_API_KEY: 'k' }, 'image_edit')).toBe('not_set_up');
  });

  it('enlarging is on only with its capability on and a route that can run', async () => {
    const upscale = async (keys: Partial<Env>, capability: boolean) =>
      (
        await service(keys, {
          ...more,
          'ai.capabilities': { image_upscale: capability },
          'ai.routes': {
            image_upscale: {
              primary: 'gemini',
              model_id: 'gemini-nano-banana-2.1',
              region: 'global',
            },
          },
        }).forApp(true)
      ).flags.image_upscale?.state;
    expect(await upscale({ GEMINI_API_KEY: 'k' }, true)).toBe('on');
    // The server refuses these two, so the app must not show the tool as on.
    expect(await upscale({ GEMINI_API_KEY: 'k' }, false)).toBe('not_set_up');
    expect(await upscale({}, true)).toBe('not_set_up');
  });
});

describe('what the feature list names to a build that did not say open_flags', () => {
  it('names only the switches builds before release B read, so one added later is left out', async () => {
    const s = service({});
    const old = Object.keys((await s.forApp(false)).flags);
    expect(new Set(old)).toEqual(new Set(FLAGS_OLD_BUILDS_READ));
    const all = Object.keys((await s.forApp(true)).flags);
    expect(all).toHaveLength(FEATURE_FLAGS.length);
    expect(all.filter((id) => !old.includes(id))).toContain('smc_journey');
  });

  it('names to app 0.4.0 only the switches that build knows (INT-08 FR-2)', async () => {
    const { flags } = await service({}).forApp(false, FLAGS_BUILD_0_4_0_READS);
    expect(new Set(Object.keys(flags))).toEqual(new Set(FLAGS_BUILD_0_4_0_READS));
    // Release A's names are not in it: with them that build refused the whole list.
    expect(flags).not.toHaveProperty('smc_nav_v3');
  });

  it('leaves out a need those builds do not know', async () => {
    const s = service({});
    const resolved = await s.resolve();
    const missing: FeatureNeed[] = ['ai_key', 'a_later_need' as FeatureNeed];
    vi.spyOn(s, 'resolve').mockResolvedValue({ ...resolved, ai: { ...resolved.ai, missing } });
    expect((await s.forApp(false)).flags.ai?.missing).toEqual(['ai_key']);
    expect((await s.forApp(true)).flags.ai?.missing).toEqual(missing);
  });
});

describe('rows a newer release wrote', () => {
  const later = {
    'ai.routes': { ...routes, a_later_capability: routes.room_segment },
    'features.flags': { overrides: { canvas_prefs: true, a_later_switch: true } },
  };

  it('keep the feature list answering', async () => {
    expect((await service({}, later).forApp(false)).flags).toHaveProperty('collections');
  });

  it('keep the staff page answering, with the overrides and routes it knows', async () => {
    const page = await service({ GEMINI_API_KEY: 'k' }, later).forConsole();
    expect(page.flags.find((f) => f.id === 'canvas_prefs')?.override).toBe(true);
    expect(page.providers.find((p) => p.name === 'gemini')?.used_by).toContain('room_redesign');
  });
});
