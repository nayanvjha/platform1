import * as SecureStore from 'expo-secure-store';
import { saveAccountLocale, syncAccountLocale } from './account-locale';
import { api } from './api';
import { activeLocale, resetLocale, setLocaleOverride } from './i18n';

/** UX-09 AC-5: the language choice comes back after a reinstall. The account is a small stand-in. */
jest.mock('./api', () => ({ api: { request: jest.fn() } }));
jest.mock('expo-secure-store', () => ({
  getItem: jest.fn(),
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

const kept = new Map<string, string>();
const account = { id: 'asha', locale: 'en-IN' };
const request = api.request as jest.Mock;
const store = SecureStore as jest.Mocked<typeof SecureStore>;

/** A new install: nothing kept on the phone, the app starts again. */
const reinstall = () => {
  kept.clear();
  resetLocale();
};

beforeEach(() => {
  process.env.EXPO_PUBLIC_HINDI_PREVIEW = '1';
  reinstall();
  account.locale = 'en-IN';
  store.getItem.mockImplementation((k) => kept.get(k) ?? null);
  store.getItemAsync.mockImplementation((k) => Promise.resolve(kept.get(k) ?? null));
  store.setItemAsync.mockImplementation((k, v) => Promise.resolve(void kept.set(k, v)));
  store.deleteItemAsync.mockImplementation((k) => Promise.resolve(void kept.delete(k)));
  request.mockReset();
  request.mockImplementation((_path: string, o: { body: { locale: string } }) => {
    account.locale = o.body.locale;
    return Promise.resolve(account);
  });
});
afterEach(() => {
  delete process.env.EXPO_PUBLIC_HINDI_PREVIEW;
  jest.resetAllMocks();
  resetLocale();
});

const choose = async (next: 'hi' | null) => {
  await setLocaleOverride(next);
  await saveAccountLocale();
};

describe('the language on the account', () => {
  it('is there again after five of five reinstalls', async () => {
    await choose('hi');
    for (let i = 0; i < 5; i += 1) {
      reinstall();
      expect(activeLocale()).toBe('en');
      await syncAccountLocale(account);
      expect(activeLocale()).toBe('hi');
    }
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('stays off after going back to the phone language and reinstalling', async () => {
    await choose('hi');
    await choose(null);
    reinstall();
    await syncAccountLocale(account);
    expect(activeLocale()).toBe('en');
  });

  it('sends a choice made offline the next time the account is read', async () => {
    request.mockRejectedValueOnce(new Error('offline'));
    await choose('hi');
    expect(account.locale).toBe('en-IN');
    await syncAccountLocale(account);
    expect(account.locale).toBe('hi-IN');
    await syncAccountLocale(account);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('keeps this phone as chosen when another phone chooses differently', async () => {
    await choose('hi');
    await choose(null);
    account.locale = 'hi-IN';
    await syncAccountLocale(account);
    expect(activeLocale()).toBe('en');
    expect(account.locale).toBe('hi-IN');
  });

  it('never turns Hindi on in a build that does not offer it', async () => {
    delete process.env.EXPO_PUBLIC_HINDI_PREVIEW;
    const g = globalThis as unknown as { __DEV__: boolean };
    const dev = g.__DEV__;
    g.__DEV__ = false;
    await syncAccountLocale({ id: 'asha', locale: 'hi-IN' });
    g.__DEV__ = dev;
    expect(activeLocale()).toBe('en');
    expect(request).not.toHaveBeenCalled();
  });

  it("does not hand the last person's language to the next one who signs in", async () => {
    await syncAccountLocale(account);
    await choose('hi');
    const ravi = { id: 'ravi', locale: 'en-IN' };
    await syncAccountLocale(ravi);
    expect(activeLocale()).toBe('en');
    // Read again on every return to the app: still nothing sent to the second account.
    await syncAccountLocale(ravi);
    expect(request).toHaveBeenCalledTimes(1);
    // The first person signs in again and has their own choice back.
    await syncAccountLocale(account);
    expect(activeLocale()).toBe('hi');
    expect(request).toHaveBeenCalledTimes(1);
  });
});
