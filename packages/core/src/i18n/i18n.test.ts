import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LOCALE,
  isLocale,
  type LocaleTable,
  normaliseLocale,
  resolveLocalised,
} from './index';

const en = {
  title: 'Collections',
  count: (n: number) => `${n} designs`,
  sizes: { small: 'Small', large: 'Large' },
  tags: ['One', 'Two'],
} as const;

describe('normaliseLocale', () => {
  it('reduces device and server tags to a locale we hold', () => {
    expect(normaliseLocale('hi')).toBe('hi');
    expect(normaliseLocale('hi-IN')).toBe('hi');
    expect(normaliseLocale('HI_in')).toBe('hi');
    expect(normaliseLocale('en-IN')).toBe('en');
    expect(normaliseLocale(' en-GB ')).toBe('en');
  });

  it('falls back to English for anything unknown, empty or missing', () => {
    for (const tag of ['ta-IN', 'fr', '', '-', null, undefined]) {
      expect(normaliseLocale(tag)).toBe(DEFAULT_LOCALE);
    }
    expect(DEFAULT_LOCALE).toBe('en');
  });

  it('knows exactly English and Hindi', () => {
    expect(isLocale('en')).toBe(true);
    expect(isLocale('hi')).toBe(true);
    expect(isLocale('hi-IN')).toBe(false);
    expect(isLocale(3)).toBe(false);
  });
});

describe('resolveLocalised', () => {
  it('returns English untouched for English', () => {
    const table: LocaleTable<typeof en> = { en, hi: { title: 'संग्रह' } };
    expect(resolveLocalised(table, 'en')).toBe(en);
  });

  it('falls back to English key by key, including nested keys and functions', () => {
    const table: LocaleTable<typeof en> = { en, hi: { title: 'संग्रह', sizes: { small: 'छोटा' } } };
    const hi = resolveLocalised(table, 'hi');
    expect(hi.title).toBe('संग्रह');
    expect(hi.sizes.small).toBe('छोटा');
    expect(hi.sizes.large).toBe('Large');
    expect(hi.count(3)).toBe('3 designs');
    expect(hi.tags).toEqual(['One', 'Two']);
    expect(Object.keys(hi)).toEqual(Object.keys(en));
  });

  it('uses a locale function when given one', () => {
    const table: LocaleTable<typeof en> = { en, hi: { count: (n) => `${n} डिज़ाइन` } };
    expect(resolveLocalised(table, 'hi').count(2)).toBe('2 डिज़ाइन');
  });

  it('never shows a blank string or a wrong-kind value: English instead', () => {
    const table = {
      en,
      hi: { title: '   ', sizes: { small: '' } },
    } as LocaleTable<typeof en>;
    const hi = resolveLocalised(table, 'hi');
    expect(hi.title).toBe('Collections');
    expect(hi.sizes.small).toBe('Small');

    const wrongKind = { en, hi: { sizes: 'oops', count: 'oops' } } as unknown as LocaleTable<
      typeof en
    >;
    const resolved = resolveLocalised(wrongKind, 'hi');
    expect(resolved.sizes).toEqual({ small: 'Small', large: 'Large' });
    expect(resolved.count(1)).toBe('1 designs');
  });

  it('falls back to English entirely when a locale has no table', () => {
    const hi = resolveLocalised({ en }, 'hi');
    expect(hi).toEqual(en);
    expect(hi.count(4)).toBe('4 designs');
  });

  it('rejects keys English does not have (type check)', () => {
    // @ts-expect-error: `subtitle` is not an English key, so Hindi may not add it.
    const table: LocaleTable<typeof en> = { en, hi: { subtitle: 'x' } };
    expect(resolveLocalised(table, 'hi').title).toBe('Collections');
  });
});

describe('inference', () => {
  it('takes the shape from English even when another locale is partial', () => {
    const resolve = <T extends object>(table: LocaleTable<T>) => resolveLocalised(table, 'hi');
    const hi = resolve({ en, hi: { title: 'संग्रह' } });
    // Compiles only if `count` stays required (inferred from English, not the partial Hindi).
    expect(hi.count(5)).toBe('5 designs');
  });
});
