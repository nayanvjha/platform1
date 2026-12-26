import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { RoomSharePage } from '@/components/sharing/RoomSharePage';
import { memberSignInOn } from '@/lib/web-features';

/**
 * AI-12 FR-5: the one room design version someone on a home project sent to the signed-in person.
 * Needs Tatva sign-in on the web (`WEB_MEMBER_SIGNIN`), then comes back here. Never indexed.
 */
export const metadata: Metadata = {
  title: { absolute: 'A room design sent to you | Tatva' },
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export const dynamic = 'force-dynamic';

export default async function SentToMeRoute({ params }: { params: Promise<{ shareId: string }> }) {
  if (!memberSignInOn(process.env)) notFound();
  const { shareId } = await params;
  if (!z.uuid().safeParse(shareId).success) notFound();
  return <RoomSharePage source={{ kind: 'person', shareId }} />;
}
