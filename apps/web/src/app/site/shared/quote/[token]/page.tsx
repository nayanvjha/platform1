import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { LinkedQuote, PublicQuote } from '@/components/member/PublicQuote';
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
  const flags = (await readAppFeatures())?.flags;
  if (flags?.quotation_studio?.state !== 'on') notFound();
  // A firm's proposal has a page of its own behind the same link.
  const proposals = flags.lab_firms?.state === 'on' && flags.lab_proposal?.state === 'on';
  return proposals ? <LinkedQuote token={token} /> : <PublicQuote token={token} />;
}
