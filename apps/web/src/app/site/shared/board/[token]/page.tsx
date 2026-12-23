import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { BoardInvitePage } from '@/components/sharing/BoardInvitePage';
import { readAppFeatures } from '@/lib/site-features';

/**
 * PT-05: the web address of a moodboard's view-only invite link, so the link can be tapped in any
 * chat app. Joining happens in the Tatva app: this page reads nothing and says nothing about the
 * board, and the app says so when a link has ended. Never indexed; the token is never a referrer.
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
  if ((await readAppFeatures())?.flags.mvx_board_collab?.state !== 'on') notFound();
  return <BoardInvitePage token={token} />;
}
