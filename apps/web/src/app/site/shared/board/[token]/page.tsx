import { BoardLinkView } from '@tatva/contracts';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { BoardInvitePage } from '@/components/sharing/BoardInvitePage';
import { BoardLinkPage } from '@/components/sharing/BoardLinkPage';
import { publicRead } from '@/lib/public-api';
import { readAppFeatures } from '@/lib/site-features';

/**
 * PT-05: the web address of a moodboard's view-only link, so it can be tapped in any chat app. With
 * `mvx_board_link_view` on, it shows the board to anyone who has the link (FR-6), read on the server;
 * a stopped, expired or unknown link is a 404. With it off, the page reads nothing and only offers to
 * open the app. Never indexed; the token is never a referrer.
 */
export const metadata: Metadata = {
  title: { absolute: 'A moodboard shared with you | Tatva' },
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export const dynamic = 'force-dynamic';

export default async function BoardInviteRoute({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(token)) notFound();
  const flags = (await readAppFeatures())?.flags;
  if (flags?.mvx_board_collab?.state !== 'on') notFound();
  if (flags.mvx_board_link_view?.state !== 'on') return <BoardInvitePage token={token} />;
  const res = await publicRead(`/shared/board/${encodeURIComponent(token)}`, BoardLinkView);
  if (res.kind === 'ok') return <BoardLinkPage token={token} board={res.data} />;
  // Only an answer about this link says it is gone; being slowed down or a fault does not.
  if (res.kind === 'gone' || (res.kind === 'failed' && res.status === 400)) notFound();
  throw new Error(`shared board ${res.kind === 'failed' ? res.status : ''}`);
}
