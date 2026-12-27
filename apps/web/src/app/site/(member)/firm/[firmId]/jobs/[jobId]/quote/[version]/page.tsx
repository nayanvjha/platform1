import { notFound } from 'next/navigation';
import { z } from 'zod';
import { FirmQuotePage } from '@/components/member/firm/FirmQuotePage';
import { siteFeatures } from '@/lib/site-features';

const Ids = z.object({
  firmId: z.uuid(),
  jobId: z.uuid(),
  version: z.coerce.number().int().min(1),
});

export default async function Page({
  params,
}: {
  params: Promise<{ firmId: string; jobId: string; version: string }>;
}) {
  const ids = Ids.safeParse(await params);
  if (!ids.success) notFound();
  const { firmRates, firmFiles, firmActuals } = await siteFeatures();
  return (
    <FirmQuotePage
      key={Object.values(ids.data).join()}
      {...ids.data}
      rates={firmRates}
      files={firmFiles}
      actuals={firmActuals}
    />
  );
}
