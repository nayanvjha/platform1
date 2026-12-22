import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ReviewWritePage } from '@/components/review-write/ReviewWritePage';
import { readAppFeatures } from '@/lib/site-features';
import { memberSignInOn } from '@/lib/web-features';

/**
 * HZ-05 (FR-3): the web address of a professional's one-time review link. The token is checked by the
 * API for the signed-in homeowner; the page is never indexed and sends no referrer.
 */
export const metadata: Metadata = {
  title: { absolute: 'Review this job | Tatva' },
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export const dynamic = 'force-dynamic';

export default async function ReviewLinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(token)) notFound();
  // The review wording waits for counsel: none of it is shown while the switch is off.
  if ((await readAppFeatures())?.flags.mvx_reviews?.state !== 'on') notFound();
  return <ReviewWritePage token={token} signInOn={memberSignInOn(process.env)} />;
}
