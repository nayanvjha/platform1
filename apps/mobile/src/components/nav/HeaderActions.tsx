import { router } from 'expo-router';
import { useUnreadBadge } from '@/lib/inbox';
import { useBellBadge } from '@/lib/notifications';
import { IconButton } from '../IconButton';
import { SHELL } from './shell-copy';

/** "Messages, 3 unread": the count is in the name, never only in the dot. */
export const messagesLabel = (unread: number) =>
  unread > 0 ? SHELL.messagesUnread(unread) : SHELL.messages;

/** UX-02 FR-2: "Inbox, 3 unread". Over 9 the name says "more than 9", matching the "9+" badge. */
export const inboxLabel = (unread: number) =>
  unread <= 0 ? SHELL.inbox : unread > 9 ? SHELL.inboxMany : SHELL.inboxUnread(unread);

/**
 * SMC-16 (3a.4) and UX-02: Search and the one Inbox bell in the header of every root screen
 * (navigation V3). The bell counts unread messages and unread updates together and opens the Inbox
 * on its Messages segment; Updates is the other segment there.
 */
export function HeaderActions({ messages = true }: { messages?: boolean }) {
  const unread = useUnreadBadge() + useBellBadge();
  return (
    <>
      <IconButton icon="search" label={SHELL.search} onPress={() => router.push('/search')} />
      {messages ? (
        <IconButton
          icon="notifications"
          label={inboxLabel(unread)}
          badge={unread}
          badgeCap={9}
          onPress={() => router.push('/messages')}
        />
      ) : null}
    </>
  );
}
