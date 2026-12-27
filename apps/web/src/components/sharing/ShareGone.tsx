import { NotAvailable } from '@/components/states/NotAvailable';
import { ROOM_SHARE_COPY as C } from './share-copy';
import { ShareOpened } from './ShareOpened';

/**
 * G-03 (section 9): a revoked, expired, unknown or malformed share link. The same words as the
 * shared room page's own "gone" state (spec 002 section 3.5), so a link cannot be used to learn that
 * a private item exists. The page answers 404 (never 403): it is rendered from `notFound()`.
 * AI-12 (section 6): a receiver page offers nothing of Tatva's own, so the link to start a design is
 * shown only where the page is a plan's (`own`).
 */
export function ShareGone({ own = false }: { own?: boolean }) {
  return (
    <>
      <ShareOpened result="gone" />
      <NotAvailable
        title={C.gone}
        code="NOT_FOUND"
        action={own ? <a href="/">{C.make_own}</a> : undefined}
      >
        {C.gone_help}
      </NotAvailable>
    </>
  );
}
