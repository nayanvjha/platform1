import NetInfo from '@react-native-community/netinfo';
import { useEffect, useRef, useSyncExternalStore } from 'react';

/**
 * A-15 connection state, one NetInfo subscription shared by every screen.
 * - online: the device reaches the internet.
 * - offline: no connection, or a captive portal or blocked network (counts as offline).
 * - reconnecting: a connection came back and is being checked (reachability not known yet).
 */
export type Connection = 'online' | 'offline' | 'reconnecting';

let current: Connection = 'online';
let unsubscribeNetInfo: (() => void) | null = null;
const listeners = new Set<() => void>();

function next(state: { isConnected: boolean | null; isInternetReachable?: boolean | null }) {
  let value: Connection;
  if (state.isConnected === false || state.isInternetReachable === false) value = 'offline';
  else if (state.isInternetReachable == null && current !== 'online') value = 'reconnecting';
  else value = 'online';
  if (value === current) return;
  current = value;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  unsubscribeNetInfo ??= NetInfo.addEventListener(next);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && unsubscribeNetInfo) {
      unsubscribeNetInfo();
      unsubscribeNetInfo = null;
      current = 'online';
    }
  };
}

const snapshot = () => current;

export function useConnection(): Connection {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/**
 * PT-03 FR-7: a screen showing a saved copy (or an offline error) reads again by itself when the
 * connection returns. `active` is true only while it does, so a live screen never reloads for it.
 * A request sent while offline can hang and fail only after the connection is back: the return it
 * missed is kept, and used once when the error arrives (test phone, 26 Dec 2026).
 */
export function useOnReconnect(active: boolean, onOnline: () => void): void {
  const connection = useConnection();
  const before = useRef(connection);
  const missed = useRef(false);
  const latest = useRef(onOnline);
  useEffect(() => {
    latest.current = onOnline;
  });
  useEffect(() => {
    const was = before.current;
    before.current = connection;
    if (was !== 'online' && connection === 'online') missed.current = true;
    if (connection !== 'online') missed.current = false;
    if (active && missed.current) {
      missed.current = false;
      latest.current();
    }
  }, [active, connection]);
}

/** Asked once, outside React: is there no working connection at this moment? */
export async function offlineNow(): Promise<boolean> {
  if (current === 'offline') return true;
  try {
    const now = await NetInfo.fetch();
    return now.isConnected === false || now.isInternetReachable === false;
  } catch {
    return false;
  }
}

/** "Try again" on an offline screen: asks the phone for its connection now, for every screen. */
export function recheckConnection(): void {
  void NetInfo.refresh()
    .then(next)
    .catch(() => undefined);
}

/** Write controls are off while this is true (MVP-D-053: nothing is queued offline). */
export function useIsOffline(): boolean {
  return useConnection() !== 'online';
}

/** The reason under a write control that is off because the device is offline (A-15). */
export const OFFLINE_REASON = "You're offline";

/**
 * The A-15 write-blocking pattern for any screen: pass `disabled` and `reason` to the primary
 * action (Button `disabled` and `reason`, ListRow `disabled` and `disabledReason`). Screens whose
 * sheet draws its own line pass it: "Connect to make changes.", "Connect to continue.".
 *
 *   const gate = useOfflineGate();
 *   <Button label="Save changes" disabled={!dirty || gate.disabled} reason={gate.reason} />
 */
export function useOfflineGate(reason: string = OFFLINE_REASON): {
  disabled: boolean;
  reason: string | undefined;
} {
  const offline = useIsOffline();
  return { disabled: offline, reason: offline ? reason : undefined };
}
