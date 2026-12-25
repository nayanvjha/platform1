import * as Notifications from 'expo-notifications';
import { clearAlerts, isAbout } from './alerts';
import { api } from './api';
import { notificationsApi } from './notifications';
import { setOpenThread } from './push';

const mocked = Notifications as jest.Mocked<typeof Notifications>;
const flush = () => new Promise((r) => setTimeout(r, 0));

/** As Android hands back an alert Google's service drew: a tag in the identifier, no data of ours. */
const drawnByGoogle = (tag: string) =>
  `expo-notifications://foreign_notifications?tag=${encodeURIComponent(tag)}&id=0`;
const alert = (identifier: string, data: Record<string, unknown> = {}) =>
  ({ request: { identifier, content: { data } } }) as unknown as Notifications.Notification;

const CHAT_A = drawnByGoogle('/messages/a');
const CHAT_B = drawnByGoogle('/messages/b');
const NOTICE = drawnByGoogle('n-1');
const SHOWN = [
  alert(CHAT_A),
  alert(CHAT_B),
  alert('drawn-by-us', { v: 1, n: 'n-9', code: 'NTF-17', link: '/messages/a' }),
  alert(NOTICE),
  alert('ours-too', { v: 1, n: 'n-2', code: 'NTF-96', link: '/x' }),
];
const cleared = () => mocked.dismissNotificationAsync.mock.calls.map((c) => c[0]);

beforeEach(() => {
  jest.clearAllMocks();
  mocked.getPresentedNotificationsAsync.mockResolvedValue(SHOWN);
  jest.spyOn(api, 'request').mockResolvedValue(undefined);
});
afterEach(() => setOpenThread(null));

describe('alerts leave the phone once read', () => {
  it('opening a chat clears that chat only, however the alert was drawn', async () => {
    setOpenThread('a');
    await flush();
    expect(cleared()).toEqual([CHAT_A, 'drawn-by-us']);
  });

  it('leaving a chat clears nothing', async () => {
    setOpenThread(null);
    await flush();
    expect(cleared()).toEqual([]);
  });

  it('reading notices clears theirs', async () => {
    await notificationsApi.markRead(['n-1', 'n-2']);
    await flush();
    expect(cleared()).toEqual([NOTICE, 'ours-too']);
    expect(mocked.dismissAllNotificationsAsync).not.toHaveBeenCalled();
  });

  it('marking all read clears every alert', async () => {
    await notificationsApi.markRead('all');
    await flush();
    expect(mocked.dismissAllNotificationsAsync).toHaveBeenCalledTimes(1);
  });

  it('keeps the alert when the notice could not be marked read', async () => {
    jest.spyOn(api, 'request').mockRejectedValue(new Error('offline'));
    await expect(notificationsApi.markRead(['n-1'])).rejects.toThrow('offline');
    await flush();
    expect(cleared()).toEqual([]);
  });

  it('a phone that refuses never breaks the screen', async () => {
    mocked.getPresentedNotificationsAsync.mockRejectedValue(new Error('no'));
    await expect(clearAlerts({ chat: 'a' })).resolves.toBeUndefined();
  });

  it('does not take an unreadable or missing tag for a match', () => {
    const base = 'expo-notifications://foreign_notifications?';
    expect(isAbout({ identifier: `${base}tag=%E0%A4%A&id=0`, data: null }, { chat: 'a' })).toBe(
      false,
    );
    expect(isAbout({ identifier: `${base}id=0`, data: undefined }, { notices: ['x'] })).toBe(false);
  });
});
