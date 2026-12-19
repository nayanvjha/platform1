import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { ThreadPage } from '@/components/consultation/ThreadPage';

export const metadata: Metadata = { title: { absolute: 'Messages | Tatva' } };

/** HZ-09 FR-6: one conversation thread, read and reply (the web has no inbox yet, UX-08). */
export default async function MemberThread({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  return <ThreadPage conversationId={id} />;
}
