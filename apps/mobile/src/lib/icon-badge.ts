import * as Notifications from 'expo-notifications';

/**
 * The number on the app icon: the bell's unread count, never one of its own (INT-08 FR-9,
 * D-MVX-INT08-01). A push brings the same number while the app is closed
 * (apps/worker/src/push/payload.ts); the app sets it again whenever it learns the count.
 *
 * iPhone shows it only when badges are allowed. An Android launcher that has no numbers says so and
 * keeps its own dot. At 0, expo-notifications on Android takes away the alerts still in the shade,
 * which are all about things already read, and tells the launcher nothing: the number goes with the
 * alerts where the launcher counts those, and a launcher that keeps its own may show the last one
 * until the next count. So 0 is only for a count that is known. Never throws, never waited on.
 */
export async function setIconBadge(count: number): Promise<void> {
  try {
    await Notifications.setBadgeCountAsync(Math.max(0, count));
  } catch {
    // The next count sets it again.
  }
}
