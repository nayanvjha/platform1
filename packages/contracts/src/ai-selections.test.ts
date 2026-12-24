import { describe, expect, it } from 'vitest';
import {
  AI_CONCEPT_LABEL,
  AI_SELECTION_COPY,
  AI_SELECTION_TYPE_ROOMS,
  AiSelection,
  AiSelectionCreate,
  AiSelectionPatch,
  AiSelectionRoomKey,
  aiSelectionName,
  HONESTY_LABELS,
} from './index';

const A = '0a4de6e1-0001-4000-8000-000000000001';

describe('AI selections (INT-02)', () => {
  it('names exactly one picture or product', () => {
    expect(AiSelectionCreate.safeParse({}).success).toBe(false);
    expect(AiSelectionCreate.safeParse({ asset_id: A, redesign_version_id: A }).success).toBe(
      false,
    );
    expect(AiSelectionCreate.parse({ redesign_version_id: A })).toEqual({
      redesign_version_id: A,
      role: 'selected',
      replace: false,
    });
  });
  it('a kept concept never carries an area, a cost or a scale (AI-12 AC-5)', () => {
    const kept = {
      id: A,
      asset_id: A,
      role: 'selected',
      room_key: null,
      room_name: 'Living room',
      title: 'Warm modern',
      label_key: 'ai_concept',
      version_number: 1,
      run_id: null,
      redesign_version_id: A,
      note: null,
      available: true,
      file_id: A,
      created_at: '2026-12-24T00:00:00.000Z',
    };
    expect(AiSelection.safeParse(kept).success).toBe(true);
    for (const extra of [
      { area_sqft: 120 },
      { net_area_mm2: 1 },
      { cost_paise: 100 },
      { price: 'about 2 lakh' },
      { scale: '1:50' },
    ])
      expect(AiSelection.safeParse({ ...kept, ...extra }).success).toBe(false);
  });
  it('keeps a note to 140 characters and an empty one is no note', () => {
    expect(AiSelectionPatch.safeParse({ note: 'x'.repeat(141) }).success).toBe(false);
    expect(AiSelectionPatch.parse({ note: '  ' }).note).toBeNull();
    expect(AiSelectionPatch.safeParse({}).success).toBe(false);
  });
  it('offers every room type with a key it accepts itself', () => {
    expect(AI_SELECTION_TYPE_ROOMS.length).toBeGreaterThan(5);
    for (const r of AI_SELECTION_TYPE_ROOMS)
      expect(AiSelectionRoomKey.safeParse(r.key).success).toBe(true);
    expect(AI_SELECTION_TYPE_ROOMS.some((r) => r.key === 't:auto')).toBe(false);
  });
  it('says the label in the card name, and never calls a choice an approval', () => {
    expect(
      aiSelectionName(
        {
          room_name: 'Living room',
          role: 'selected',
          label_key: 'ai_concept',
          version_number: 3,
          title: 'x',
        },
        AI_CONCEPT_LABEL,
      ),
    ).toBe('Living room concept, Tatva AI concept, not measured, version 3');
    const words = Object.values(AI_SELECTION_COPY)
      .map((v) => (typeof v === 'function' ? v('x') : v))
      .join(' ');
    expect(words).not.toMatch(/approv/i);
    expect(words).not.toMatch(/—/);
  });
  it('has one text for the Tatva AI concept label', () => {
    expect(HONESTY_LABELS.ai_concept.text).toBe(AI_CONCEPT_LABEL);
  });
});
