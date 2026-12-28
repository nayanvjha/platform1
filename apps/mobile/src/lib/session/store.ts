import * as SecureStore from 'expo-secure-store';
import { API_BASE_URL } from '../config';

/**
 * The member session token lives only in the device keychain / keystore (MVP-D-114,
 * security order 6: SecureStore, never AsyncStorage). It never leaves this device and is not
 * included in backups. P1 provides the storage; sign-in issues the token in P3.
 */
// A development build pointed at a server on this computer keeps that sign-in apart, so it never
// signs the phone out of the test server. A release build only ever has an https address.
export const sessionKey = (api: string) =>
  api.startsWith('http://') ? 'tatva.session.local' : 'tatva.session.v1';
const KEY = sessionKey(API_BASE_URL);
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

export const sessionStore = {
  async get(): Promise<string | null> {
    return SecureStore.getItemAsync(KEY, OPTIONS);
  },
  async set(token: string): Promise<void> {
    await SecureStore.setItemAsync(KEY, token, OPTIONS);
  },
  async clear(): Promise<void> {
    await SecureStore.deleteItemAsync(KEY, OPTIONS);
  },
};

export type SessionStore = typeof sessionStore;
