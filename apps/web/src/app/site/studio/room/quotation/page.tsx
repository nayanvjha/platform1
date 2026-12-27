import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { QuoteCheck } from '@/components/room/QuoteCheck';
import { siteFeatures } from '@/lib/site-features';
import { z } from 'zod';

/** A quotation beside the room the person planned. */
export const metadata: Metadata = {
  title: { absolute: 'Check a quotation | Tatva' },
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ room?: string | string[] }>;
}) {
  const room = z.uuid().safeParse((await searchParams).room);
  if (!(await siteFeatures()).quoteCheck || !room.success) notFound();
  return <QuoteCheck roomId={room.data} />;
}
