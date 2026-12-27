import { notFound } from 'next/navigation';
import { z } from 'zod';
import { FirmDeletedPage } from '@/components/member/firm/FirmPrivacyPage';

export default async function Page({ params }: { params: Promise<{ deletionId: string }> }) {
  const { deletionId } = await params;
  if (!z.uuid().safeParse(deletionId).success) notFound();
  return <FirmDeletedPage deletionId={deletionId} />;
}
