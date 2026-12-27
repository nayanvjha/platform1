import { notFound } from 'next/navigation';
import { z } from 'zod';
import { NewClientRoom } from '@/components/member/firm/rooms/ClientRoomPage';

const Ids = z.object({ firmId: z.uuid(), jobId: z.uuid() });

export default async function Page({
  params,
}: {
  params: Promise<{ firmId: string; jobId: string }>;
}) {
  const ids = Ids.safeParse(await params);
  if (!ids.success) notFound();
  return <NewClientRoom key={Object.values(ids.data).join()} {...ids.data} />;
}
