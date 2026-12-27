import { notFound } from 'next/navigation';
import { z } from 'zod';
import { FirmFilesPage } from '@/components/member/firm/FirmFilesPage';
import { siteFeatures } from '@/lib/site-features';

const Ids = z.object({
  firmId: z.uuid(),
  jobId: z.uuid(),
  version: z.coerce.number().int().min(1),
});

/** What the client's copy of a quote says, and its files. */
export default async function Page({
  params,
}: {
  params: Promise<{ firmId: string; jobId: string; version: string }>;
}) {
  const ids = Ids.safeParse(await params);
  if (!ids.success || !(await siteFeatures()).firmFiles) notFound();
  return <FirmFilesPage key={Object.values(ids.data).join()} {...ids.data} />;
}
