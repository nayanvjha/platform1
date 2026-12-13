import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EDIT_FRAGMENTS,
  EDIT_FRAGMENT_KEYS_V7,
  EDIT_FRAGMENT_KEYS_V8,
  compileEdit,
  editFragmentsFrom,
  editVersionFrom,
  referenceFragment,
} from './edit';
import { MEASUREMENT_RE, MONEY_RE } from '../hooks';

const base = {
  kind: 'replace' as const,
  scope: 'local' as const,
  instruction: 'a teak armchair',
  maskMode: 'none' as const,
  bounds: { x0: 0.1, y0: 0.5, x1: 0.4, y1: 0.9 },
};
const NEW_KEYS = EDIT_FRAGMENT_KEYS_V8.filter(
  (k) => !(EDIT_FRAGMENT_KEYS_V7 as readonly string[]).includes(k),
);

describe('edit e8 (AHS-P06.5 reference tools)', () => {
  it('adds four fragments, with no measurement, money or em dash', () => {
    expect(NEW_KEYS).toEqual([
      'edit.reference.item',
      'edit.reference.material',
      'edit.reference.collage',
      'edit.reference.text',
    ]);
    for (const k of NEW_KEYS) {
      expect(MEASUREMENT_RE.test(DEFAULT_EDIT_FRAGMENTS[k]), k).toBe(false);
      expect(MONEY_RE.test(DEFAULT_EDIT_FRAGMENTS[k]), k).toBe(false);
      expect(DEFAULT_EDIT_FRAGMENTS[k]).not.toMatch(/—/);
    }
  });

  it('picks the sentence from kind, role and placement', () => {
    const f = DEFAULT_EDIT_FRAGMENTS;
    expect(referenceFragment({ kind: 'replace', referenceRole: 'furniture' })).toBe(
      f['edit.reference.item'],
    );
    expect(referenceFragment({ kind: 'add', referenceRole: 'furniture' })).toBe(
      f['edit.reference.item'],
    );
    expect(referenceFragment({ kind: 'material', referenceRole: 'material' })).toBe(
      f['edit.reference.material'],
    );
    expect(referenceFragment({ kind: 'add', referenceRole: 'furniture', collage: true })).toBe(
      f['edit.reference.collage'],
    );
    // Anything else stays inspiration only, as before.
    expect(referenceFragment({ kind: 'colour', referenceRole: 'style' })).toBe(
      f['edit.reference'].replace('{role}', 'style'),
    );
    expect(referenceFragment({ kind: 'replace', referenceRole: 'material' })).toContain(
      'inspiration',
    );
  });

  it('e8 states the item and the writing rule; e7 with the same input is unchanged', () => {
    const e7 = compileEdit({ ...base, referenceRole: 'furniture', version: 'e7' });
    const e8 = compileEdit({ ...base, referenceRole: 'furniture', version: 'e8' });
    expect(e7.instruction).toContain('inspiration for the furniture only');
    expect(e7.instruction).not.toContain(DEFAULT_EDIT_FRAGMENTS['edit.reference.text']);
    expect(e8.instruction).toContain(DEFAULT_EDIT_FRAGMENTS['edit.reference.item']);
    expect(e8.instruction).toContain(DEFAULT_EDIT_FRAGMENTS['edit.reference.text']);
    expect(e8.instruction).not.toContain('inspiration for the furniture only');
    expect(e8.compiler_version).toBe('e8');
    // e8 keeps every e7 rule.
    expect(e8.instruction).toContain(DEFAULT_EDIT_FRAGMENTS['edit.keep.doors']);
    // The collage names the paste and the region in words for a maskless adapter.
    const collage = compileEdit({
      ...base,
      kind: 'add',
      referenceRole: 'furniture',
      collage: true,
      version: 'e8',
    });
    expect(collage.instruction).toContain(DEFAULT_EDIT_FRAGMENTS['edit.reference.collage']);
    expect(collage.region_words).toBe('the part in the lower left of the picture');
  });

  it('e8 with no reference equals e7 apart from the version', () => {
    const e7 = compileEdit({ ...base, version: 'e7' });
    const e8 = compileEdit({ ...base, version: 'e8' });
    expect(e8.instruction).toBe(e7.instruction);
  });

  it('reads e8 from a stored row and fills stored fragments', () => {
    expect(editVersionFrom({ compiler_version: 'e8' })).toBe('e8');
    expect(editVersionFrom({ compiler_version: 'e9' })).toBe('e1');
    const f = editFragmentsFrom({ fragments: { 'edit.reference.item': 'Stored item words.' } });
    expect(f['edit.reference.item']).toBe('Stored item words.');
    expect(f['edit.reference.collage']).toBe(DEFAULT_EDIT_FRAGMENTS['edit.reference.collage']);
  });
});
