import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { SharedRooms } from '@/components/room/SharedRooms';
import { siteFeatures } from '@/lib/site-features';

export const metadata: Metadata = { title: { absolute: 'The room | Tatva' } };

/** The room a homeowner sent in this conversation. 404 while `lab_send_room` is off. */
export default async function SharedRoomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!(await siteFeatures()).sendRoom || !z.uuid().safeParse(id).success) notFound();
  return <SharedRooms conversationId={id} />;
}
