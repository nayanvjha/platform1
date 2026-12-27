import { notFound } from 'next/navigation';
import { z } from 'zod';
import { QuoteBuilder } from '@/components/member/QuoteBuilder';

const Ids = z.object({ firmId: z.uuid(), jobId: z.uuid() });

/** The draft quote of an outside job, on the builder every quote uses. */
export default async function Page({
  params,
}: {
  params: Promise<{ firmId: string; jobId: string }>;
}) {
  const ids = Ids.safeParse(await params);
  if (!ids.success) notFound();
  return <QuoteBuilder key={Object.values(ids.data).join()} {...ids.data} />;
}
