import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ProJobs } from '@/components/member/ProJobs';
import { siteFeatures } from '@/lib/site-features';

export const metadata: Metadata = { title: { absolute: 'All jobs | Tatva' } };

/** UX-07 FR-8: every job of a professional. A row opens its quote, so it needs `quotation_studio`. */
export default async function Page() {
  if (!(await siteFeatures()).quoteDocument) notFound();
  return <ProJobs />;
}
