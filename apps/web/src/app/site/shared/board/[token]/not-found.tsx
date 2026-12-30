import { NotAvailable } from '@/components/states/NotAvailable';
import { ROOM_SHARE_COPY as C } from '@/components/sharing/share-copy';

/** PT-05: a board link that was stopped, ran out or never was. All read the same. */
export default function SharedBoardNotFound() {
  return (
    <NotAvailable
      title="This board is no longer shared"
      code="NOT_FOUND"
      action={<a href="/">{C.make_own}</a>}
    >
      Ask the person who sent it for a new link.
    </NotAvailable>
  );
}
