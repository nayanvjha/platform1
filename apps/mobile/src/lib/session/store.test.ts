import * as SecureStore from 'expo-secure-store';
import { sessionKey, sessionStore } from './store';

describe('sessionStore', () => {
  it('keeps the token in SecureStore, device-only, and clears it', async () => {
    await sessionStore.set('opaque-token');
    expect(await sessionStore.get()).toBe('opaque-token');
    expect(SecureStore.setItemAsync).toHaveBeenCalledWith('tatva.session.local', 'opaque-token', {
      keychainAccessible: 'WHEN_UNLOCKED_THIS_DEVICE_ONLY',
    });
    await sessionStore.clear();
    expect(await sessionStore.get()).toBeNull();
  });

  it('keeps the sign-in of a server on this computer apart from the real one', () => {
    expect(sessionKey('https://tatva.example/api/v1')).toBe('tatva.session.v1');
    expect(sessionKey('http://127.0.0.1:4010/api/v1')).toBe('tatva.session.local');
  });
});
