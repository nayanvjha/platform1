import * as Notifications from 'expo-notifications';

/**
 * Taking Tatva's own alerts off the phone once the person has seen what they were about.
 *
 * An alert that arrives while the app is closed is drawn by Google's service, without our data: all
 * the app gets back is its tag, inside the identifier. The worker therefore sends a tag
 * (apps/worker/src/push/payload.ts): the chat's link for a message, the notice's id for the rest.
 * An alert drawn while the app is open, and every one on iPhone, still holds our data.
 */
export type Seen = 'all' | { chat: string } | { notices: string[] };

interface Alert {
  identifier: string;
  data: Record<string, unknown> | null | undefined;
}

function tagOf(identifier: string): string | null {
  if (!identifier.startsWith('expo-notifications://foreign_notifications')) return null;
  const m = /[?&]tag=([^&]*)/.exec(identifier);
  try {
    return m ? decodeURIComponent(m[1]!) : null;
  } catch {
    return null;
  }
}

/** Whether this alert is about what was seen. */
export function isAbout(alert: Alert, seen: Exclude<Seen, 'all'>): boolean {
  const tag = tagOf(alert.identifier);
  if ('chat' in seen) {
    const link = `/messages/${seen.chat}`;
    return tag === link || (alert.data?.code === 'NTF-17' && alert.data.link === link);
  }
  const n = alert.data?.n;
  return seen.notices.some((id) => id === tag || id === n);
}

/** Never throws and never waits on: a stale alert is a small thing, a failed screen is not. */
export async function clearAlerts(seen: Seen): Promise<void> {
  try {
    if (seen === 'all') {
      await Notifications.dismissAllNotificationsAsync();
      return;
    }
    const shown = await Notifications.getPresentedNotificationsAsync();
    await Promise.all(
      shown
        .filter((a) =>
          isAbout({ identifier: a.request.identifier, data: a.request.content.data }, seen),
        )
        .map((a) => Notifications.dismissNotificationAsync(a.request.identifier)),
    );
  } catch {
    // The person can still swipe it away.
  }
}
