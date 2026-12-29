import { Me } from '@tatva/contracts';
import * as SecureStore from 'expo-secure-store';
import { api } from './api';
import { hindiPreview, localeOverride, setLocaleOverride } from './i18n';

/**
 * UX-09 FR-5: the language choice is kept on the account as well as on the phone, so it is there
 * after a reinstall. The account holds `hi-IN` for Hindi and `en-IN` for anything else.
 *
 * `SENT_KEY` is what this phone last told the account. With nothing sent and nothing chosen the
 * phone is new, and takes the account's choice; otherwise the choice made here stands, and is sent
 * again if it did not arrive. Two phones with different choices so never overwrite each other in
 * turns.
 *
 * `USER_KEY` is whose choice the phone holds. When someone else signs in, their own account decides:
 * the last person's language is neither shown to them nor sent to their account.
 */
export const SENT_KEY = 'tatva.locale.sent.v1';
export const USER_KEY = 'tatva.locale.user.v1';
type AccountLocale = 'en-IN' | 'hi-IN';

const chosen = (): AccountLocale => (localeOverride() === 'hi' ? 'hi-IN' : 'en-IN');

/** Tells the account what is chosen on this phone. Quiet when offline: `syncAccountLocale` retries. */
export async function saveAccountLocale(): Promise<void> {
  const locale = chosen();
  try {
    await api.request('/me', { method: 'PATCH', body: { locale }, schema: Me });
    await SecureStore.setItemAsync(SENT_KEY, locale);
  } catch {
    // The choice still holds on this phone.
  }
}

/** Run when the account is read: takes its choice on a new phone, else sends one that is owed. */
export async function syncAccountLocale(me: Pick<Me, 'id' | 'locale'>): Promise<void> {
  const holder = await SecureStore.getItemAsync(USER_KEY).catch(() => me.id);
  if (holder !== me.id) await SecureStore.setItemAsync(USER_KEY, me.id).catch(() => undefined);
  if (holder !== null && holder !== me.id) {
    const hindi = me.locale === 'hi-IN' && hindiPreview();
    await setLocaleOverride(hindi ? 'hi' : null);
    await SecureStore.setItemAsync(SENT_KEY, chosen()).catch(() => undefined);
    return;
  }
  const sent = await SecureStore.getItemAsync(SENT_KEY).catch(() => null);
  if (sent === null && localeOverride() === null) {
    // Hindi awaits its review, so only a build that offers it follows the account to it.
    if (me.locale !== 'hi-IN' || !hindiPreview()) return;
    await setLocaleOverride('hi');
    await SecureStore.setItemAsync(SENT_KEY, 'hi-IN').catch(() => undefined);
  } else if (chosen() !== (sent ?? 'en-IN')) await saveAccountLocale();
}
