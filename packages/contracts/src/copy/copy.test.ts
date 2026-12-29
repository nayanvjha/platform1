import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { reviewOf } from '../labels';
import { CATALOGUE } from './all';
import { createT, defineCopy, ENGLISH_DEVICE, type CopyEntry, type CopyLocale } from './index';

// UX-09 FR-1 and FR-2. The rules every entry keeps are in scripts/lint-copy.test.mjs (FR-3).
const WORDS = defineCopy({
  'test.draft': { en: 'Save', hi: 'सेव करें', review: 'draft' },
  'test.reviewed': {
    en: '{n} of {of}',
    hi: '{of} में से {n}',
    review: 'reviewed',
    reviewed_by: 'A reader',
    reviewed_on: '2027-01-05',
  },
  'test.english': { en: 'Plan for {name}', review: 'draft' },
  'test.blank': { en: 'Back', hi: ' ', review: 'draft' },
});
const on = (locale: CopyLocale, drafts: boolean) =>
  createT(WORDS, { locale: () => locale, drafts: () => drafts });

describe('t(id, params)', () => {
  it('shows a Hindi draft only when the person turned the preview on', () => {
    expect(on('hi', false)('test.draft')).toBe('Save');
    expect(on('hi', true)('test.draft')).toBe('सेव करें');
    expect(on('en', true)('test.draft')).toBe('Save');
  });

  it('shows reviewed Hindi on a Hindi device, in Hindi word order', () => {
    expect(on('hi', false)('test.reviewed', { n: 2, of: 5 })).toBe('5 में से 2');
    expect(on('en', false)('test.reviewed', { n: 2, of: 5 })).toBe('2 of 5');
  });

  it('falls back to English where Hindi is missing or blank', () => {
    expect(on('hi', true)('test.english', { name: 'Meera' })).toBe('Plan for Meera');
    expect(on('hi', true)('test.blank')).toBe('Back');
  });

  it('reads the device on every call, and never fills in words found inside a value', () => {
    let locale: CopyLocale = 'en';
    const t = createT(WORDS, { locale: () => locale, drafts: () => true });
    expect(t('test.draft')).toBe('Save');
    locale = 'hi';
    expect(t('test.draft')).toBe('सेव करें');
    expect(t('test.english', { name: '{name} $& {of}' })).toBe('Plan for {name} $& {of}');
  });

  it('refuses an unknown id, and missing or misnamed params, when compiled', () => {
    const t = createT(WORDS, ENGLISH_DEVICE);
    // @ts-expect-error not an id of the catalogue given
    expect(() => t('test.nothing')).toThrow();
    // @ts-expect-error {name} is not filled in
    expect(t('test.english')).toBe('Plan for {name}');
    // @ts-expect-error the entry has {name}, not {who}
    expect(t('test.english', { who: 'Meera' })).toBe('Plan for {name}');
  });
});

describe('the catalogue', () => {
  it('has the ten namespaces the requirement names, each in the file of its own name (FR-1)', () => {
    const ten = [
      'nav',
      'home',
      'create',
      'journey',
      'ai',
      'quote',
      'job',
      'states',
      'errors',
      'labels',
    ].sort();
    const spaces = Object.keys(CATALOGUE).map((id) => id.split('.')[0]);
    expect([...new Set(spaces)].sort()).toEqual(ten);
    const files = readdirSync(__dirname)
      .filter((f) => f.endsWith('.ts') && !/^(index|all)\.ts$|\.test\.ts$/.test(f))
      .map((f) => f.slice(0, -3));
    expect(files.sort()).toEqual(ten);
  });

  it('has a Hindi draft for every nav, create, home, states and labels entry (FR-4)', () => {
    const missing = Object.entries(CATALOGUE as Record<string, CopyEntry>)
      .filter(([id]) => /^(nav|create|home|states|labels)\./.test(id))
      .filter(([, e]) => !e.hi?.trim())
      .map(([id]) => id);
    expect(missing).toEqual([]);
  });

  it('gives every entry its own id, and shows no Hindi until a review is recorded', () => {
    const t = createT<Record<string, CopyEntry>>(CATALOGUE, {
      locale: () => 'hi',
      drafts: () => false,
    });
    for (const [id, entry] of Object.entries(CATALOGUE)) {
      expect(entry.id).toBe(id);
      expect(t(id)).toBe(entry.en);
    }
  });

  it('is reviewed as a whole only once every entry is', () => {
    expect(reviewOf([WORDS['test.reviewed'], WORDS['test.draft']])).toEqual({ state: 'draft' });
    expect(reviewOf([WORDS['test.reviewed']])).toEqual({
      state: 'reviewed',
      reviewed_by: 'A reader',
      reviewed_on: '2027-01-05',
    });
  });

  it('puts only the labels and states in the main barrel, so web pages do not carry the rest', () => {
    const src = join(__dirname, '..');
    const imported = readdirSync(src)
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
      .flatMap((f) => [
        ...readFileSync(join(src, f), 'utf8').matchAll(/from '\.\/copy(?:\/([a-z]+))?'/g),
      ])
      .map((m) => m[1])
      .filter(Boolean);
    expect([...new Set(imported)].sort()).toEqual(['labels', 'states']);
    // Nor does the helper's own entry point pull a namespace in.
    expect(readFileSync(join(src, 'copy/index.ts'), 'utf8')).not.toMatch(/^import/m);
  });
});
