import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { QuoteDetails } from '@/components/member/QuoteSetup';
import { siteFeatures } from '@/lib/site-features';

export const metadata: Metadata = { title: { absolute: 'Business details | Tatva' } };

/** INT-05 (`quotation_studio`): the details printed on every quote. */
export default async function Page() {
  if (!(await siteFeatures()).quoteDocument) notFound();
  return <QuoteDetails />;
}
