import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { QuoteBuilder } from '@/components/member/QuoteBuilder';
import { siteFeatures } from '@/lib/site-features';

export const metadata: Metadata = { title: { absolute: 'Quote | Tatva' } };

/** INT-05 (`quotation_studio`): the quote of one job, built and sent by its professional. */
export default async function Page({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  if (!z.uuid().safeParse(jobId).success) notFound();
  if (!(await siteFeatures()).quoteDocument) notFound();
  return <QuoteBuilder jobId={jobId} />;
}
