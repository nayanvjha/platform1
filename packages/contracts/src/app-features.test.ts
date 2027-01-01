import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  AiCapabilitiesSetting,
  AiLimitsInForce,
  AiLimitsSetting,
  AiReaperSetting,
  AiRoutesSetting,
  AppFeatures,
  FEATURE_FLAGS,
  FeatureFlagId,
  FeatureFlagsSetting,
  FLAGS_BUILD_0_4_0_READS,
  FLAGS_OLD_BUILDS_READ,
  NEEDS_OLD_BUILDS_READ,
  readStoredSetting,
} from './index';
import { z } from './zod';

const on = { state: 'on', missing: [] };

describe('the names older builds read (release A, main 27bd3529, 17 Dec 2026)', () => {
  it('is exactly the 111 names of that release, whatever is added later', () => {
    // The hash was taken from FeatureFlagId at 27bd3529. Do not update it: leave the new name out.
    const names = [...FLAGS_OLD_BUILDS_READ].sort();
    expect(names).toHaveLength(111);
    expect(createHash('sha256').update(names.join()).digest('hex')).toBe(
      '0b1d01ef4d6c6b49d7aeac26d478b534cdc34bcc2a75d4fbad89f60a453fc0d9',
    );
    expect([...NEEDS_OLD_BUILDS_READ]).toEqual(['ai_key', 'rate_source', 'vastu_source']);
  });

  it('shows why it exists: the closed list of that release refuses one new name', () => {
    const released = z.object({
      flags: z.partialRecord(
        z.enum([...FLAGS_OLD_BUILDS_READ]),
        z.object({
          state: z.enum(['on', 'off', 'not_set_up']),
          missing: z.array(z.enum(['ai_key', 'rate_source', 'vastu_source'])),
        }),
      ),
    });
    expect(released.safeParse({ flags: { collections: on } }).success).toBe(true);
    expect(released.safeParse({ flags: { collections: on, smc_journey: on } }).success).toBe(false);
  });
});

describe('the names installed app 0.4.0 reads (build 15, commit d0418726, 14 Dec 2026)', () => {
  it('is exactly the 102 names of that build, whatever is added later', () => {
    // The hash was taken from FeatureFlagId at d0418726. Do not update it: leave the new name out.
    const names = [...FLAGS_BUILD_0_4_0_READS].sort();
    expect(names).toHaveLength(102);
    expect(createHash('sha256').update(names.join()).digest('hex')).toBe(
      'f440962c020ef316fa97b280a37f26203acd62bc922fdaec05129574aea84c28',
    );
  });

  it('every one is still a switch today, so that build never loses an area it has', () => {
    const today = new Set<string>(FeatureFlagId.options);
    expect([...FLAGS_BUILD_0_4_0_READS].filter((id) => !today.has(id))).toEqual([]);
  });
});

describe('AppFeatures reads the answer of a later server', () => {
  it('leaves out a switch, a state or a need it does not know, and keeps the rest', () => {
    const { flags } = AppFeatures.parse({
      flags: {
        collections: on,
        smc_journey: on,
        a_later_switch: on,
        ai: { state: 'a_later_state', missing: [] },
        photo_analysis: { state: 'not_set_up', missing: ['a_later_need'] },
      },
    });
    expect(flags).toEqual({ collections: on, smc_journey: on });
  });

  it('keeps every switch it knows', () => {
    const all = Object.fromEntries(FeatureFlagId.options.map((id) => [id, on]));
    expect(AppFeatures.parse({ flags: all }).flags).toEqual(all);
    expect(FEATURE_FLAGS.every((f) => f.id in all)).toBe(true);
  });

  it.each([{}, { flags: null }, { flags: [] }, { flags: 'on' }])('still refuses %j', (answer) => {
    expect(AppFeatures.safeParse(answer).success).toBe(false);
  });
});

describe('readStoredSetting: a row a newer release wrote', () => {
  const caps = { room_analysis: true, design_brief: false, room_redesign: false, moodboard: false };
  const route = { primary: 'fake', model_id: 'fake-text-1', region: 'local' };

  it.each([
    ['ai.capabilities', AiCapabilitiesSetting, caps, { ...caps, later: true }],
    ['ai.routes', AiRoutesSetting, { plan_edit: route }, { plan_edit: route, later: route }],
    ['ai.limits', AiLimitsSetting, {}, { later: { count: 1 } }],
    ['features.flags', FeatureFlagsSetting, { overrides: {} }, { overrides: { later: true } }],
    [
      'ai.reaper',
      AiReaperSetting,
      { stale_minutes: 20, per_capability: {} },
      { stale_minutes: 20, per_capability: { later: 5 } },
    ],
  ])('%s: the unknown name is left out and reported', (key, schema, read, stored) => {
    const names: string[][] = [];
    const before = JSON.stringify(stored);
    expect(readStoredSetting(key, z.any().pipe(schema), stored, (n) => names.push(n))).toEqual(
      read,
    );
    expect(names).toEqual([['later']]);
    expect(JSON.stringify(stored)).toBe(before);
  });

  it('a stored limit wins over the one in code, and the one in code is there without it', () => {
    const limit = { count: 5, period_days: 1, warn_at: 4 };
    const read = (stored: object) => readStoredSetting('ai.limits', AiLimitsInForce, stored);
    const room_talk = { count: 200, period_days: 7, warn_at: 160 };
    expect(read({})).toEqual({
      search_parse: { count: 100, period_days: 7, warn_at: 80 },
      room_talk,
    });
    expect(read({ search_parse: limit, later: limit })).toEqual({ search_parse: limit, room_talk });
  });

  it('reports nothing when every name is known', () => {
    const names: string[][] = [];
    readStoredSetting('ai.capabilities', AiCapabilitiesSetting, caps, (n) => names.push(n));
    expect(names).toEqual([]);
  });

  it('still refuses a wrong value, with or without an unknown name beside it', () => {
    for (const bad of [
      { ...caps, moodboard: 'yes' },
      { ...caps, moodboard: 'yes', later: true },
    ])
      expect(() => readStoredSetting('ai.capabilities', AiCapabilitiesSetting, bad)).toThrow();
  });

  it('still refuses an unknown key in any other setting', () => {
    const schema = z.object({ enabled: z.boolean() }).strict();
    expect(() =>
      readStoredSetting('features.canvas', schema, { enabled: true, staff_only: true }),
    ).toThrow();
  });
});
