import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { bellRead, clearBell, notificationsApi, refreshBell } from './notifications';
import { installHandler, permission, requestPermission } from './push';

/** INT-08 FR-9: the number on the app icon is the bell's unread count, and nobody's after sign-out. */
const mocked = Notifications as jest.Mocked<typeof Notifications>;
const count = (notifications: number) => ({
  notifications,
  messages: 9,
  conversations_with_unread: 4,
});
const icon = () => mocked.setBadgeCountAsync.mock.calls.map((c) => c[0]);

let badges: jest.SpyInstance;
beforeEach(() => {
  clearBell();
  jest.clearAllMocks();
  badges = jest.spyOn(notificationsApi, 'badges').mockResolvedValue(count(3));
  jest.spyOn(notificationsApi, 'registerDevice').mockRejectedValue(new Error('not here'));
});

it('follows the bell: set when the count is read, lower as notices are read, 0 when all are', async () => {
  await refreshBell();
  bellRead(1);
  bellRead('all');
  expect(icon()).toEqual([3, 2, 0]);
});

it('a tap that opens the app does not empty the phone before the count is known', async () => {
  // Marked read before the first count came back: 0 here would take every other alert away.
  bellRead(1);
  expect(icon()).toEqual([]);
  await new Promise((r) => setTimeout(r, 0));
  expect(icon()).toEqual([3]);
  bellRead(1);
  expect(icon()).toEqual([3, 2]);
});

it('is set again when the bell has not moved: a push may have changed it meanwhile', async () => {
  await refreshBell();
  await refreshBell();
  expect(icon()).toEqual([3, 3]);
});

it('stays as it is when the count cannot be read', async () => {
  badges.mockRejectedValue(new Error('offline'));
  await refreshBell();
  expect(icon()).toEqual([]);
});

it('is cleared when the session ends, and a count still on its way does not bring it back', async () => {
  let answer: (v: ReturnType<typeof count>) => void = () => undefined;
  badges.mockReturnValue(new Promise((r) => (answer = r)));
  const late = refreshBell();
  clearBell();
  answer(count(5));
  await late;
  expect(icon()).toEqual([0]);
});

it('a phone whose launcher has no numbers changes nothing in the app', async () => {
  mocked.setBadgeCountAsync.mockRejectedValueOnce(new Error('no badges here'));
  await expect(refreshBell()).resolves.toBeUndefined();
});

it('an alert that arrives while the app is open sets the number it carries', async () => {
  installHandler();
  const { handleNotification } = mocked.setNotificationHandler.mock.calls[0]![0]!;
  const behaviour = await handleNotification({ request: { content: { data: {} } } } as never);
  expect(behaviour.shouldSetBadge).toBe(true);
});

describe('the iPhone permission', () => {
  const real = Platform.OS;
  beforeEach(() => Object.defineProperty(Platform, 'OS', { get: () => 'ios', configurable: true }));
  afterEach(() => Object.defineProperty(Platform, 'OS', { get: () => real, configurable: true }));
  const allowed = (allowsBadge: boolean | null) =>
    mocked.getPermissionsAsync.mockResolvedValueOnce({
      status: 'granted',
      canAskAgain: true,
      granted: true,
      ios: { status: 2, allowsBadge },
    } as never);
  const asked = { ios: { allowAlert: true, allowBadge: true, allowSound: true } };

  it('asks for the number together with alerts and sounds', async () => {
    await requestPermission();
    expect(mocked.requestPermissionsAsync).toHaveBeenCalledWith(asked);
  });

  it('is asked for once more where it never was, and never where the person turned it off', async () => {
    allowed(null);
    expect((await permission()).status).toBe('granted');
    expect(mocked.requestPermissionsAsync).toHaveBeenCalledWith(asked);
    mocked.requestPermissionsAsync.mockClear();
    allowed(false);
    await permission();
    allowed(true);
    await permission();
    expect(mocked.requestPermissionsAsync).not.toHaveBeenCalled();
  });
});
