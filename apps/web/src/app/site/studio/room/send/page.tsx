import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SendRoom } from '@/components/room/SendRoom';
import { siteFeatures } from '@/lib/site-features';
import { z } from 'zod';

/** One kept room goes to one professional, after a yes to exactly what they will see. */
export const metadata: Metadata = {
  title: { absolute: 'Send my room | Tatva' },
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ room?: string | string[] }>;
}) {
  const room = z.uuid().safeParse((await searchParams).room);
  if (!(await siteFeatures()).sendRoom || !room.success) notFound();
  return <SendRoom roomId={room.data} />;
}
