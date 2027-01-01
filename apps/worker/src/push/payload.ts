import { PUSH_CODES } from '@tatva/core';
import type { PushMessage } from './provider';

export type Priority = 'critical' | 'high' | 'normal' | 'low';

/**
 * How long the push service keeps trying a phone that is off (D-P11-31, PROPOSED): account and
 * safety news keeps longest, a message for a day, since an old message push is only noise once
 * the app shows the thread.
 */
export const TTL_SECONDS: Record<Priority, number> = {
  critical: 28 * 86_400,
  high: 7 * 86_400,
  normal: 86_400,
  low: 6 * 3_600,
};

/** Codes that wake an Android phone at high priority: messages and verification decisions. */
const HIGH = new Set(['NTF-10', 'NTF-11', 'NTF-12', 'NTF-13', 'NTF-49', 'NTF-50', 'NTF-51']);

export interface PayloadInput {
  token: string;
  platform: 'android' | 'ios';
  code: string;
  notificationId: string;
  title: string;
  body: string;
  link: string | null;
  priority: Priority;
  /** The member's unread notices when the push goes (`unreadNoticeCount`). */
  unread: number;
}

/**
 * One message per device (P11.2-3, D-P11-24). Android and iPhone get the same title, body and
 * data `{v: 1, n, code, link}`; only the transport fields differ. The badge is the same unread count
 * as the bell (INT-08 FR-9, D-MVX-INT08-01; D-P11-24 sent none). Expo passes it to an iPhone only;
 * on Android the count is the bell's, in the app. Nothing personal goes beyond the copy fixed when
 * the notice was written (NQA-09).
 */
export function buildPushMessage(input: PayloadInput): PushMessage {
  const entry = PUSH_CODES[input.code];
  if (!entry) throw new Error(`not a push code: ${input.code}`);
  const message: PushMessage = {
    to: input.token,
    title: input.title,
    body: input.body,
    data: { v: 1, n: input.notificationId, code: input.code, link: input.link },
    sound: 'default',
    badge: Math.max(0, input.unread),
    ttl: TTL_SECONDS[input.priority],
    priority: entry.channel === 'messages' || HIGH.has(input.code) ? 'high' : 'normal',
  };
  if (input.platform === 'android') {
    message.channelId = entry.channel;
    // One alert per chat, the newest; every other notice keeps its own.
    message.tag = input.code === 'NTF-17' && input.link ? input.link : input.notificationId;
  } else message.interruptionLevel = 'active';
  return message;
}
