import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { ShortlistPage } from '@/components/shortlist/ShortlistPage';

export const metadata: Metadata = { title: { absolute: 'Shortlist | Tatva' } };

/** HZ-08: a project's shortlist and compare (behind `mvx_shortlist`). */
export default async function MemberShortlist({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  return <ShortlistPage projectId={id} />;
}
