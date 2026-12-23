import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ProQuotes } from '@/components/member/ProQuotes';
import { siteFeatures } from '@/lib/site-features';

export const metadata: Metadata = { title: { absolute: 'Quotes | Tatva' } };

/** INT-05 (`quotation_studio`): the professional's quotes. */
export default async function Page() {
  if (!(await siteFeatures()).quoteDocument) notFound();
  return <ProQuotes />;
}
