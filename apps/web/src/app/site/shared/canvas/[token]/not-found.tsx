import { NotAvailable } from '@/components/states/NotAvailable';
import { ROOM_SHARE_COPY as C } from '@/components/sharing/share-copy';
import { ShareOpened } from '@/components/sharing/ShareOpened';

/**
 * MB-09 (FR-9): a moodboard link that was stopped, ran out or never was. All three read the same, so
 * a link cannot be used to learn that a moodboard exists.
 */
export default function SharedMoodboardNotFound() {
  return (
    <>
      <ShareOpened result="gone" />
      <NotAvailable
        title="This moodboard is no longer shared"
        code="NOT_FOUND"
        action={<a href="/">{C.make_own}</a>}
      >
        Ask the person who sent it for a new link.
      </NotAvailable>
    </>
  );
}
