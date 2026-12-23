import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { QuoteCompare } from '@/components/member/QuoteCompare';
import { siteFeatures } from '@/lib/site-features';

export const metadata: Metadata = { title: { absolute: 'Compare quotes | Tatva' } };

/** INT-05 FR-7: the quotes of one project beside each other. `?job=` starts with one chosen. */
export default async function MemberQuotes({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ job?: string | string[] }>;
}) {
  const [{ id }, { job }] = await Promise.all([params, searchParams]);
  if (!z.uuid().safeParse(id).success) notFound();
  const f = await siteFeatures();
  if (!f.projectSpine || !f.quoteCompare) notFound();
  const first = z.uuid().safeParse(job);
  return <QuoteCompare projectId={id} first={first.success ? first.data : null} />;
}
