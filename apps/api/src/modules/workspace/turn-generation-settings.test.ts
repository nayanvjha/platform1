import { candidateStyles } from '@tatva/ai';
import type { GenerationSpec, WorkspaceSettings } from '@tatva/contracts';
import { describe, expect, it, vi } from 'vitest';
import { turnGenerationSettings } from './turn-generation-settings';

// AI-08 follow-up (gen 5, run c067a396): a room with a saved Modern Indian style, then a chat
// restyle whose card says "Japandi". TEST FIXTURES (ids are made up).
const MODERN_INDIAN = '11111111-1111-4111-8111-000000000001';
const JAPANDI = '11111111-1111-4111-8111-000000000002';
const ids: Record<string, string> = { 'modern-indian': MODERN_INDIAN, japandi: JAPANDI };
const slugOf = (id: string | null | undefined) =>
  Object.entries(ids).find(([, v]) => v === id)?.[0] ?? null;
const saved: WorkspaceSettings = {
  room_type: 'kitchen_modular',
  style_id: MODERN_INDIAN,
  prompt: 'Cane and brass, festive',
  concepts: 3,
};
const japandi = {
  kind: 'generate' as const,
  direction: 'Japandi restyle with natural wood, soft neutral tones and clean lines',
};
const lookup = (known = true) =>
  vi.fn((s: string) => Promise.resolve(known ? (ids[s] ?? null) : null));

/** The styles the brief would be built from, as `generate()` resolves them (slug from the id). */
const briefStyles = (s: WorkspaceSettings) =>
  candidateStyles(
    {
      prompt_text: s.prompt ?? '',
      style_id: s.style_id ?? null,
      style_slug: slugOf(s.style_id),
      concepts: 3,
    } as unknown as GenerationSpec,
    3,
  ).map((x) => x.slug);

describe('AI-08 follow-up: the style the member asks for now wins over the saved style', () => {
  it('a direction naming Japandi queues Japandi, not the saved Modern Indian', async () => {
    const out = await turnGenerationSettings(saved, japandi, lookup());
    expect(out.style_id).toBe(JAPANDI);
    expect(out.prompt).toBe(japandi.direction);
    expect(briefStyles(out)).toEqual(['japandi']);
    // Before the fix the saved style rode along and every look was Modern Indian.
    expect(briefStyles({ ...saved, prompt: japandi.direction })).toEqual(['modern-indian']);
  });

  it('a named style missing from the library drops the saved style so the words decide', async () => {
    const out = await turnGenerationSettings(saved, japandi, lookup(false));
    expect(out.style_id).toBeUndefined();
    expect(briefStyles(out)).toEqual(['japandi']);
  });

  it("the intent's own style wins; a refinement that names no style keeps the saved one", async () => {
    expect(
      (await turnGenerationSettings(saved, { ...japandi, style_id: 'japandi' }, lookup())).style_id,
    ).toBe(JAPANDI);
    const warmer = await turnGenerationSettings(
      saved,
      { kind: 'generate', direction: 'warmer light and less clutter' },
      lookup(),
    );
    expect(warmer.style_id).toBe(MODERN_INDIAN);
    expect(warmer.prompt).toBe('warmer light and less clutter');
    expect(warmer.room_type).toBe('kitchen_modular');
  });

  it("the intent's own style missing from the library here still drops the saved style", async () => {
    // As the fake planner and possibly gen 5: style_id 'japandi', but no styles row resolves it.
    const out = await turnGenerationSettings(
      saved,
      { ...japandi, style_id: 'japandi' },
      lookup(false),
    );
    expect(out.style_id).toBeUndefined();
    expect(briefStyles(out)).toEqual(['japandi']);
  });

  it('an unknown style id that names no library style keeps the saved style', async () => {
    const out = await turnGenerationSettings(
      saved,
      { kind: 'generate', direction: 'a fresh look', style_id: 'not-a-style' },
      lookup(false),
    );
    expect(out.style_id).toBe(MODERN_INDIAN);
  });

  // Gen 9 (staging run e4126e0c), the stored shape: saved Modern Indian, the direction names Japandi.
  const GEN9 =
    'Japandi bathroom restyle: calm warm-neutral palette, natural wood, soft matte textures, clean simple lines, minimal furnishing and few loose accessories';

  it('gen 9: the style the card names wins even when the intent echoes the saved style', async () => {
    const out = await turnGenerationSettings(
      saved,
      { kind: 'generate', direction: GEN9, style_id: 'modern-indian' },
      lookup(),
    );
    expect(out.style_id).toBe(JAPANDI);
    expect(briefStyles(out)).toEqual(['japandi']);
  });

  it('gen 9 without a style_id: Japandi, not the saved Modern Indian', async () => {
    const out = await turnGenerationSettings(
      saved,
      { kind: 'generate', direction: GEN9 },
      lookup(),
    );
    expect(out.style_id).toBe(JAPANDI);
  });

  it('running it again over a request stored before the fix gives the same answer', async () => {
    const stored = { ...saved, prompt: GEN9 };
    const intent = { kind: 'generate' as const, direction: GEN9, style_id: 'modern-indian' };
    const once = await turnGenerationSettings(stored, intent, lookup());
    expect(await turnGenerationSettings(once, intent, lookup())).toEqual(once);
  });

  it('keeps the preservation the intent asks for', async () => {
    const out = await turnGenerationSettings(
      saved,
      { ...japandi, preservation: 'flexible' },
      lookup(),
    );
    expect(out.preservation).toBe('flexible');
  });
});
