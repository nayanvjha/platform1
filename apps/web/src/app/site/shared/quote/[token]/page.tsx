import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PublicQuote } from '@/components/member/PublicQuote';
import { SHARE_TOKEN } from '@/components/sharing/share-check';
import { readAppFeatures } from '@/lib/site-features';

/** The address is the key to the quote, so it is not indexed and never sent on to another site. */
export const metadata: Metadata = {
  title: { absolute: 'Quote | Tatva' },
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export const dynamic = 'force-dynamic';

/** INT-05 (`quotation_studio`): a quote opened from the link its professional sent. */
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!SHARE_TOKEN.test(token)) notFound();
  if ((await readAppFeatures())?.flags.quotation_studio?.state !== 'on') notFound();
  return <PublicQuote token={token} />;
}
