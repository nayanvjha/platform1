import {
  Badges,
  Device,
  NotificationList,
  NoticeEmail,
  NotificationPreferences,
  type RegisterDevice,
  type UpdatePreferences,
} from '@tatva/contracts';
import { badgeText } from '@tatva/core';
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { z } from 'zod';
import { clearAlerts } from './alerts';
import { api } from './api';
import { localised } from './i18n';
import { setIconBadge } from './icon-badge';

/**
 * Notifications data (P11, 08 §2.14): the centre (A-13), preferences (A-19), devices and the
 * bell count. Nothing here logs a notice's title or body, or a push token.
 */
export const NOTICE_PAGE = 20;

function prefsQuery(installationId: string | null): string {
  const q = new URLSearchParams({ channels: 'email,sms' });
  if (installationId) q.set('installation_id', installationId);
  return q.toString();
}

export const notificationsApi = {
  list: (cursor: string | null = null, limit = NOTICE_PAGE) => {
    const q = new URLSearchParams({ limit: String(limit) });
    if (cursor) q.set('cursor', cursor);
    return api.request(`/notifications?${q.toString()}`, { schema: NotificationList });
  },
  markRead: async (ids: string[] | 'all') => {
    await api.request('/notifications/read', {
      method: 'POST',
      body: ids === 'all' ? { all: true } : { ids },
      schema: z.undefined(),
    });
    void clearAlerts(ids === 'all' ? 'all' : { notices: ids });
  },
  badges: () => api.request('/me/badges', { schema: Badges }),
  // W4.05 and W4.06: `channels=email,sms` asks for the email and SMS rows and their state. The
  // server ships before this build; its answer without SMS fields still parses.
  preferences: (installationId: string | null) =>
    api.request(`/me/notification-preferences?${prefsQuery(installationId)}`, {
      schema: NotificationPreferences,
    }),
  updatePreferences: (body: UpdatePreferences, installationId: string | null) =>
    api.request(`/me/notification-preferences?${prefsQuery(installationId)}`, {
      method: 'PUT',
      body,
      schema: NotificationPreferences,
    }),
  /** W4.05: set the email for notices; the server mails a code (202, pending). */
  setEmail: (email: string) =>
    api.request('/me/email', { method: 'PUT', body: { email }, schema: NoticeEmail }),
  /** W4.05: the code as typed on A-19 or from the link in the email. */
  verifyEmail: (token: string) =>
    api.request('/me/email/verify', { method: 'POST', body: { token }, schema: NoticeEmail }),
  registerDevice: (body: RegisterDevice) =>
    api.request('/me/devices', { method: 'POST', body, schema: Device }),
};

// -----------------------------------------------------------------------------------------------
// The bell (D-P11-11): unread notices from GET /me/badges, capped "99+" (D-P11-10). The Messages
// tab keeps its own count from the inbox (already right, lib/inbox.ts).

let bell = 0;
/** False until the count has been read for this account: 0 then means nobody asked, not nothing unread. */
let known = false;
/** Raised when the session ends, so a count still on its way for that account is dropped. */
let session = 0;
const listeners = new Set<() => void>();
function setBell(n: number) {
  if (n === bell) return;
  bell = n;
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useBellBadge(): number {
  return useSyncExternalStore(
    subscribe,
    () => bell,
    () => bell,
  );
}

const BELL = localised({
  en: { none: 'Notifications', unread: (n: string) => `Notifications, ${n} unread` },
  hi: { none: 'सूचनाएँ', unread: (n: string) => `सूचनाएँ, ${n} नहीं पढ़ी` },
});

/** The bell's screen-reader name (A-09): "Notifications, {n} unread", capped like the badge. */
export function bellLabel(count: number): string {
  const text = badgeText(count, 99);
  return text ? BELL.unread(text) : BELL.none;
}

/** The bell and the app icon together, so the two numbers are always the same (INT-08 FR-9). */
function setUnread(n: number) {
  known = true;
  setBell(n);
  // Even when the bell has not moved: a push may have changed the icon while the app was closed.
  void setIconBadge(n);
}

/** Reads the counts; a failure keeps the last one. Also called when a push arrives. */
export async function refreshBell(): Promise<void> {
  const asked = session;
  try {
    const { notifications } = await notificationsApi.badges();
    if (asked === session) setUnread(notifications);
  } catch {
    // The bell waits for the next refresh.
  }
}

/**
 * After reading in A-13, or a tap on an alert: the bell drops at once, before the next refresh. A tap
 * that opens the app can be marked read before the first count is here. Taking one from that 0 would
 * say nothing is unread, and on Android 0 also takes every other alert off the phone, so it asks.
 */
export function bellRead(count: number | 'all'): void {
  if (count !== 'all' && !known) {
    void refreshBell();
    return;
  }
  setUnread(count === 'all' ? 0 : Math.max(0, bell - count));
}

/** The session ended, by sign-out or by the server: nobody's count stays on the bell or the icon. */
export function clearBell(): void {
  session += 1;
  setUnread(0);
  known = false;
}

/** Refreshes the bell on mount, on a role change and on return to the foreground. */
export function useBellRefresh(key: string | null): void {
  useEffect(() => {
    if (!key) {
      // Not known yet, or signed out (`clearBell` cleared the icon then): the icon is left alone.
      setBell(0);
      known = false;
      return undefined;
    }
    void refreshBell();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void refreshBell();
    });
    return () => sub.remove();
  }, [key]);
}
