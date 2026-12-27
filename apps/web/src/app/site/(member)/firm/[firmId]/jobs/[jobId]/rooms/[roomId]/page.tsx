import { notFound } from 'next/navigation';
import { z } from 'zod';
import { ClientRoomPage } from '@/components/member/firm/rooms/ClientRoomPage';
import { siteFeatures } from '@/lib/site-features';

const Ids = z.object({ firmId: z.uuid(), jobId: z.uuid(), roomId: z.uuid() });

/** The part of the room a link opens on. Anything else opens it as usual. */
const RoomTab = z.enum(['brief', 'design', 'cost', 'proposal', 'site']);

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ firmId: string; jobId: string; roomId: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const ids = Ids.safeParse(await params);
  if (!ids.success) notFound();
  const features = await siteFeatures();
  return (
    <ClientRoomPage
      key={Object.values(ids.data).join()}
      {...ids.data}
      open={RoomTab.safeParse((await searchParams).tab).data}
      itemRates={features.firmCost}
      proposals={features.firmProposal}
      site={features.firmSite}
    />
  );
}
