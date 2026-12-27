import { notFound } from 'next/navigation';
import { z } from 'zod';
import { FirmJobPage } from '@/components/member/firm/FirmJobPage';
import { siteFeatures } from '@/lib/site-features';

const Ids = z.object({ firmId: z.uuid(), jobId: z.uuid() });

export default async function Page({
  params,
}: {
  params: Promise<{ firmId: string; jobId: string }>;
}) {
  const ids = Ids.safeParse(await params);
  if (!ids.success) notFound();
  const { firmRates, firmFiles, firmTiming, firmActuals, clientRooms, firmSite } =
    await siteFeatures();
  return (
    <FirmJobPage
      key={Object.values(ids.data).join()}
      {...ids.data}
      rates={firmRates}
      files={firmFiles}
      rooms={clientRooms}
      site={firmSite}
      timing={firmTiming}
      actuals={firmActuals}
    />
  );
}
