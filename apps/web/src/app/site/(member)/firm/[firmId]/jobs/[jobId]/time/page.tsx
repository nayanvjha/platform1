import { notFound } from 'next/navigation';
import { z } from 'zod';
import { FirmTimerPage } from '@/components/member/firm/FirmTimerPage';
import { siteFeatures } from '@/lib/site-features';

const Ids = z.object({ firmId: z.uuid(), jobId: z.uuid() });

/** Time a task on a job. */
export default async function Page({
  params,
}: {
  params: Promise<{ firmId: string; jobId: string }>;
}) {
  const ids = Ids.safeParse(await params);
  if (!ids.success || !(await siteFeatures()).firmTiming) notFound();
  return <FirmTimerPage key={Object.values(ids.data).join()} {...ids.data} />;
}
