import { router } from 'expo-router';
import { SegmentTabs } from '../SegmentTabs';

const ITEMS = [
  { id: 'messages', label: 'Messages' },
  { id: 'updates', label: 'Updates' },
] as const;
export type InboxSegment = (typeof ITEMS)[number]['id'];

/**
 * UX-02 FR-2: the two halves of the Inbox. Messages is the conversations list (`/messages`);
 * Updates is the notification centre (`/notifications`). Both screens draw this control above
 * their list, so the pair reads as one Inbox; old links to either still work.
 */
export function InboxSegments({ active }: { active: InboxSegment }) {
  return (
    <SegmentTabs
      items={ITEMS}
      value={active}
      onChange={(v) => {
        if (v === active) return;
        router.replace(v === 'messages' ? '/messages' : '/notifications');
      }}
    />
  );
}
