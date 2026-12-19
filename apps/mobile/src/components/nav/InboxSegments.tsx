import { router } from 'expo-router';
import { SegmentTabs } from '../SegmentTabs';
import { SHELL } from './shell-copy';

const IDS = ['messages', 'updates'] as const;
export type InboxSegment = (typeof IDS)[number];

/**
 * UX-02 FR-2: the two halves of the Inbox. Messages is the conversations list (`/messages`);
 * Updates is the notification centre (`/notifications`). Both screens draw this control above
 * their list, so the pair reads as one Inbox; old links to either still work. Updates is pushed
 * over the tabs, so one Back from it returns to Messages, and a second leaves the Inbox.
 */
export function InboxSegments({ active }: { active: InboxSegment }) {
  return (
    <SegmentTabs
      items={IDS.map((id) => ({ id, label: SHELL[id] }))}
      value={active}
      onChange={(v) => {
        if (v === active) return;
        // Messages is a tab and Updates a screen over the tabs. Going to Updates pushes it, so Back
        // returns to Messages; going to Messages pops back to the tabs. `replace` would swap the
        // whole tab shell out and lose the tab history.
        if (v === 'updates') router.push('/notifications');
        else router.dismissTo('/messages');
      }}
    />
  );
}
