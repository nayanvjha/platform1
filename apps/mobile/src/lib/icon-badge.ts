import * as Notifications from 'expo-notifications';

/**
 * The number on the app icon: the bell's unread count, never one of its own (INT-08 FR-9,
 * D-MVX-INT08-01). A push brings the same number while the app is closed
 * (apps/worker/src/push/payload.ts); the app sets it again whenever it learns the count.
 *
 * iPhone shows it only when badges are allowed. An Android launcher that has no numbers says so and
 * keeps its own dot. At 0, Android also takes away the alerts still in the shade, which are all
 * about things already read. Never throws and is never waited on.
 */
export async function setIconBadge(count: number): Promise<void> {
  try {
    await Notifications.setBadgeCountAsync(Math.max(0, count));
  } catch {
    // The next count sets it again.
  }
}
