import { notFound } from 'next/navigation';
import { z } from 'zod';
import { FirmActualsPage } from '@/components/member/firm/FirmActualsPage';
import { siteFeatures } from '@/lib/site-features';

const Ids = z.object({ firmId: z.uuid(), jobId: z.uuid() });

/** What was quoted beside what it cost. */
export default async function Page({
  params,
}: {
  params: Promise<{ firmId: string; jobId: string }>;
}) {
  const ids = Ids.safeParse(await params);
  if (!ids.success || !(await siteFeatures()).firmActuals) notFound();
  return <FirmActualsPage key={Object.values(ids.data).join()} {...ids.data} />;
}
