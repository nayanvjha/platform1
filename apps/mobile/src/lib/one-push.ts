import type { router } from 'expo-router';

/** Taps this close together on the same thing are one tap; the slow phone needs this long to move on. */
export const SAME_TAP_MS = 800;

/**
 * A quick second tap on a row or a button used to open the same page again on top of itself, and
 * Back then went through every copy. A push to the address just pushed is dropped while the taps
 * keep coming; any other address, and the same one a moment later, opens as before.
 */
export function dropRepeatPushes(r: Pick<typeof router, 'push'>, now: () => number = Date.now) {
  const push = r.push;
  let last = { key: '', at: -Infinity };
  r.push = (...to) => {
    const key = JSON.stringify(to[0]);
    const repeat = key === last.key && now() - last.at < SAME_TAP_MS;
    last = { key, at: now() };
    if (!repeat) push(...to);
  };
}
