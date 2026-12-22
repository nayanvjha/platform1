import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { ThreadPage } from '@/components/consultation/ThreadPage';
import { siteFeatures } from '@/lib/site-features';
import { webFlagOn } from '@/lib/web-features';

export const metadata: Metadata = { title: { absolute: 'Messages | Tatva' } };

/**
 * HZ-09 FR-6: one conversation thread, read and reply (the web has no inbox yet, UX-08). A plain 404
 * while `mvx_consultation` is off.
 */
export default async function MemberThread({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!(await siteFeatures()).consultation || !z.uuid().safeParse(id).success) notFound();
  return <ThreadPage conversationId={id} plans={webFlagOn('plan_generation', process.env)} />;
}
