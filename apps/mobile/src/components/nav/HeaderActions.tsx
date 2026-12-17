import { router } from 'expo-router';
import { useUnreadBadge } from '@/lib/inbox';
import { IconButton } from '../IconButton';

/** "Messages, 3 unread": the count is in the name, never only in the dot. */
export const messagesLabel = (unread: number) =>
  unread > 0 ? `Messages, ${unread} unread` : 'Messages';

/** SMC-16 (3a.4): Search and Messages in the header of every root screen (navigation V3). */
export function HeaderActions({ messages = true }: { messages?: boolean }) {
  const unread = useUnreadBadge();
  return (
    <>
      <IconButton icon="search" label="Search" onPress={() => router.push('/search')} />
      {messages ? (
        <IconButton
          icon="messages"
          label={messagesLabel(unread)}
          badge={unread}
          badgeCap={9}
          onPress={() => router.push('/messages')}
        />
      ) : null}
    </>
  );
}
