import { LABELS_HI_REVIEW } from '@tatva/contracts';
import * as SecureStore from 'expo-secure-store';
import {
  activeLocale,
  deviceLocale,
  hindiPreview,
  localeOverride,
  LOCALE_OVERRIDE_KEY,
  localised,
  resetLocale,
  REVIEWED_LOCALES,
  setLocaleOverride,
} from './i18n';

/** P0.1: the app's locale store and the `localised()` helper (pure fallback is tested in core). */

const store = SecureStore as unknown as { getItem?: (k: string) => string | null };

const COPY = localised({
  en: {
    title: 'Collections',
    count: (n: number) => `${n} designs`,
    sizes: { small: 'Small', large: 'Large' },
  } as const,
  hi: { title: 'संग्रह', sizes: { small: 'छोटा' } },
});

beforeEach(() => {
  resetLocale();
  delete store.getItem;
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('active locale', () => {
  it('reads the phone language, but follows it only for a reviewed locale (P3.1)', () => {
    jest
      .spyOn(Intl, 'DateTimeFormat')
      .mockReturnValue({ resolvedOptions: () => ({ locale: 'hi-IN' }) } as Intl.DateTimeFormat);
    expect(deviceLocale()).toBe('hi');
    // Hindi awaits a native speaker's review, so a Hindi phone still opens in English.
    expect(REVIEWED_LOCALES).not.toContain('hi');
    // UX-09 AC-3: Hindi follows the phone only once the review record names its reviewer.
    expect(REVIEWED_LOCALES.includes('hi')).toBe(LABELS_HI_REVIEW.state === 'reviewed');
    expect(activeLocale()).toBe('en');
    expect(localeOverride()).toBeNull();
  });

  it('follows an English phone with no choice stored', () => {
    jest
      .spyOn(Intl, 'DateTimeFormat')
      .mockReturnValue({ resolvedOptions: () => ({ locale: 'en-IN' }) } as Intl.DateTimeFormat);
    expect(activeLocale()).toBe('en');
  });

  it('shows the Hindi preview in development or with EXPO_PUBLIC_HINDI_PREVIEW=1 only', () => {
    const before = process.env.EXPO_PUBLIC_HINDI_PREVIEW;
    const g = globalThis as unknown as { __DEV__: boolean };
    const dev = g.__DEV__;
    try {
      g.__DEV__ = false;
      delete process.env.EXPO_PUBLIC_HINDI_PREVIEW;
      expect(hindiPreview()).toBe(false);
      process.env.EXPO_PUBLIC_HINDI_PREVIEW = '1';
      expect(hindiPreview()).toBe(true);
      delete process.env.EXPO_PUBLIC_HINDI_PREVIEW;
      g.__DEV__ = true;
      expect(hindiPreview()).toBe(true);
    } finally {
      g.__DEV__ = dev;
      if (before === undefined) delete process.env.EXPO_PUBLIC_HINDI_PREVIEW;
      else process.env.EXPO_PUBLIC_HINDI_PREVIEW = before;
    }
  });

  it('uses English when the phone language is unknown or Intl fails', () => {
    jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(() => {
      throw new Error('no Intl');
    });
    expect(activeLocale()).toBe('en');
  });

  it('reads a stored choice synchronously and prefers it to the phone', () => {
    store.getItem = jest.fn((k: string) => (k === LOCALE_OVERRIDE_KEY ? 'hi' : null));
    expect(activeLocale()).toBe('hi');
    expect(localeOverride()).toBe('hi');
  });

  it('ignores a stored value that is not a locale', () => {
    store.getItem = () => 'klingon';
    expect(localeOverride()).toBeNull();
  });

  it('stores and clears the choice on the phone', async () => {
    await setLocaleOverride('hi');
    expect(activeLocale()).toBe('hi');
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(LOCALE_OVERRIDE_KEY, 'hi');
    await setLocaleOverride(null);
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith(LOCALE_OVERRIDE_KEY);
    expect(localeOverride()).toBeNull();
  });
});

describe('localised()', () => {
  it('reads English by default', async () => {
    await setLocaleOverride('en');
    expect(COPY.title).toBe('Collections');
    expect(COPY.sizes.large).toBe('Large');
    expect(COPY.count(2)).toBe('2 designs');
  });

  it('switches on the next read, with English per missing key (nested and functions)', async () => {
    await setLocaleOverride('hi');
    expect(COPY.title).toBe('संग्रह');
    expect(COPY.sizes.small).toBe('छोटा');
    expect(COPY.sizes.large).toBe('Large');
    expect(COPY.count(3)).toBe('3 designs');
    await setLocaleOverride('en');
    expect(COPY.title).toBe('Collections');
  });

  it('keeps English keys for Object.keys, spread and equality', async () => {
    await setLocaleOverride('hi');
    expect(Object.keys(COPY)).toEqual(['title', 'count', 'sizes']);
    expect({ ...COPY }.title).toBe('संग्रह');
    expect('sizes' in COPY).toBe(true);
  });

  it('cannot be written to', async () => {
    await setLocaleOverride('en');
    try {
      (COPY as { title: string }).title = 'x';
    } catch {
      // Strict-mode callers get a TypeError; either way the words stay.
    }
    expect(COPY.title).toBe('Collections');
  });
});
