import type { AiProvider, AiRoutesSetting, StructuredRequest } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { aiAdapters, FAKE_ADAPTER, REAL_ADAPTERS } from './adapters';
import {
  firmRefusal,
  namePattern,
  withoutPeople,
  type FirmAiState,
  type FirmGuard,
} from './firm-guard';
import { FAL_ADAPTER } from './fal';
import { noWeakerTerms, PROVIDER_TERMS } from './provider-terms';
import { AiRegistry } from './registry';

const FIRM = '5a1c1c52-0000-4000-8000-000000000001';
const real = (name: string, trains = false) => {
  const got: StructuredRequest[] = [];
  const base = aiAdapters('test')[0]!;
  const answer = (req: StructuredRequest) => {
    got.push(req);
    return Promise.resolve({ output: {} } as never);
  };
  const adapter: AiProvider = {
    name,
    safety: base.safety,
    features: { ...base.features, trains_on_inputs: trains },
    analyseImage: answer,
    generateText: answer,
    editImage: answer as never,
    estimate: (op, r) => base.estimate(op, r),
    health: () => base.health(),
  };
  return { adapter, got };
};
const all = (primary: string, fallback?: string) =>
  ({
    plan_edit: { primary, ...(fallback ? { fallback } : {}), model_id: 'm', region: 'global' },
    room_redesign: { primary, model_id: 'm', region: 'global' },
    plan_render: { primary, model_id: 'm', region: 'global' },
  }) as AiRoutesSetting;
const on = (...names: string[]) => Object.fromEntries(names.map((n) => [n, { enabled: true }]));
const picture = {
  file_id: FIRM,
  url: 'https://example.test/x',
  mime: 'image/png' as const,
  width: 1,
  height: 1,
  sha256: 'a'.repeat(64),
};
const req = (more: Partial<StructuredRequest> = {}): StructuredRequest => ({
  capability: 'plan_edit',
  model_id: 'm',
  prompt_version: 'p1',
  system: 'Change the plan.',
  user_text: 'Make the wardrobe wider',
  images: [],
  schema: {},
  max_output_tokens: 10,
  ...more,
});
function setup(state: Partial<FirmAiState> = {}, firm: string | null = FIRM) {
  const now: FirmAiState = { permission: 'p', approved: ['anthropic'], names: [], ...state };
  const guard: FirmGuard = {
    firm: () => firm,
    state: () => Promise.resolve(now),
    offline: FAKE_ADAPTER,
  };
  return { now, guard };
}

describe('a firm’s work and AI providers', () => {
  it('has read terms for every real provider, with a page and a date', () => {
    expect(Object.keys(PROVIDER_TERMS)).toEqual(expect.arrayContaining([...REAL_ADAPTERS]));
    for (const t of Object.values(PROVIDER_TERMS)) {
      expect(t.sources.every((s) => s.startsWith('https://'))).toBe(true);
      expect(t.read_on).toMatch(/^2026-/);
    }
    expect(PROVIDER_TERMS.runway!.trains).toBe('yes');
  });

  it('calls a provider only while the permission and the approval both hold', async () => {
    const { adapter, got } = real('anthropic');
    const { now, guard } = setup();
    const route = new AiRegistry([adapter], guard).resolve(
      'plan_edit',
      all('anthropic'),
      on('anthropic'),
    );
    await route.primary.generateText(req());
    expect(got).toHaveLength(1);
    // Taken back between two calls of one run: the second is stopped.
    now.permission = null;
    await expect(route.primary.generateText(req())).rejects.toMatchObject({
      reason: 'firm_permission',
    });
    now.permission = 'p';
    now.approved = [];
    await expect(route.primary.generateText(req())).rejects.toMatchObject({
      reason: 'firm_provider',
    });
    expect(got).toHaveLength(1);
  });

  it('never uses a provider whose terms allow training, approved or not', () => {
    for (const name of ['runway', FAL_ADAPTER, 'unknown']) {
      const { adapter } = real(name);
      const { guard } = setup({ approved: [name] });
      const r = new AiRegistry([adapter], guard);
      expect(() => r.resolve('plan_edit', all(name), on(name)), name).toThrow('no_adapter');
    }
    const { adapter } = real('anthropic', true);
    const { guard } = setup();
    expect(() =>
      new AiRegistry([adapter], guard).resolve('plan_edit', all('anthropic'), on('anthropic')),
    ).toThrow('no_adapter');
  });

  it('refuses a photo before any call, and lets a drawing made by Tatva through', async () => {
    const { adapter, got } = real('anthropic');
    const { guard } = setup();
    const r = new AiRegistry([adapter], guard);
    expect(() => r.resolve('room_redesign', all('anthropic'), on('anthropic'))).toThrow(
      'firm_photo',
    );
    const text = r.resolve('plan_edit', all('anthropic'), on('anthropic')).primary;
    await expect(text.analyseImage(req({ images: [picture] }))).rejects.toMatchObject({
      reason: 'firm_photo',
    });
    expect(got).toHaveLength(0);
    const drawn = r.resolve('plan_render', all('anthropic'), on('anthropic')).primary;
    await drawn.analyseImage(req({ capability: 'plan_render', images: [picture] }));
    expect(got).toHaveLength(1);
  });

  it('does not fall back to weaker data terms', () => {
    expect(noWeakerTerms('anthropic', 'openai-image')).toBe(true);
    expect(noWeakerTerms('anthropic', 'gemini')).toBe(false);
    expect(noWeakerTerms('anthropic', 'fal')).toBe(false);
    expect(noWeakerTerms('anthropic', 'unknown')).toBe(false);
    const { guard } = setup({ approved: ['anthropic', 'gemini'] });
    const adapters = [real('anthropic').adapter, real('gemini').adapter];
    const firm = new AiRegistry(adapters, guard);
    const routes = all('anthropic', 'gemini');
    const providers = on('anthropic', 'gemini');
    expect(firm.resolve('plan_edit', routes, providers).fallback).toBeUndefined();
    // A person's own work keeps the fallback it had.
    const { guard: person } = setup({}, null);
    expect(
      new AiRegistry(adapters, person).resolve('plan_edit', routes, providers).fallback?.name,
    ).toBe('gemini');
  });

  it('takes names and contacts out of the words, and leaves the design in', async () => {
    const { adapter, got } = real('anthropic');
    const { guard } = setup({
      names: ['Asha Teak Verma', 'रमेश शर्मा', 'Oak & Stone Interiors', 'Jo'],
    });
    const route = new AiRegistry([adapter], guard).resolve(
      'plan_edit',
      all('anthropic'),
      on('anthropic'),
    );
    await route.primary.generateText(
      req({
        user_text:
          'Asha wants teak shelves. Call VERMA on 98765 43210 or asha@example.test. ' +
          'रमेश को ओक चाहिए. Oak & Stone Interiors asked for 2400 mm oak. Jo said 600 x 2100. Joint ashamed.',
      }),
    );
    const said = got[0]!.user_text;
    expect(said).toBe(
      '[name removed] wants teak shelves. Call [name removed] on [number removed] or [email removed]. ' +
        '[name removed] को ओक चाहिए. [name removed] asked for 2400 mm oak. [name removed] said 600 x 2100. Joint ashamed.',
    );
    expect(got[0]!.system).toBe('Change the plan.');
  });

  it('keeps bytes, ids and numbers as they are', () => {
    const bytes = new Uint8Array([1, 2]);
    const v = { id: FIRM, n: 98765432, bytes, words: ['Asha', { t: 'Asha' }] };
    expect(withoutPeople(v, namePattern(['Asha']))).toEqual({
      id: FIRM,
      n: 98765432,
      bytes,
      words: ['[name removed]', { t: '[name removed]' }],
    });
    expect(namePattern(['', ' '])).toBeNull();
  });

  it('says before the work starts why it would stop', () => {
    const state: FirmAiState = { permission: 'p', approved: [], names: [] };
    const route = { primary: 'anthropic', fallback: 'fake' };
    expect(firmRefusal({ ...state, permission: null }, route, on('fake'), 'fake')).toBe(
      'firm_permission',
    );
    expect(firmRefusal(state, route, on('anthropic'), 'fake')).toBe('firm_provider');
    expect(firmRefusal(state, route, on('fake'), 'fake')).toBeNull();
    expect(
      firmRefusal({ ...state, approved: ['anthropic'] }, route, on('anthropic'), 'fake'),
    ).toBeNull();
    expect(
      firmRefusal({ ...state, approved: ['fal'] }, { primary: 'fal' }, on('fal'), 'fake'),
    ).toBe('firm_provider');
  });
});
