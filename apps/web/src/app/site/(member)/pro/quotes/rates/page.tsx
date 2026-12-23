import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { RateLibraryPage } from '@/components/member/QuoteSetup';
import { siteFeatures } from '@/lib/site-features';

export const metadata: Metadata = { title: { absolute: 'Rate library | Tatva' } };

/** INT-05 (`quotation_studio`): the professional's own rates. */
export default async function Page() {
  if (!(await siteFeatures()).quoteDocument) notFound();
  return <RateLibraryPage />;
}
