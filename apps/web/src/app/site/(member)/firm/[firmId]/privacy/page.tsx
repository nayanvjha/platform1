import { notFound } from 'next/navigation';
import { z } from 'zod';
import { FirmPrivacyPage } from '@/components/member/firm/FirmPrivacyPage';

export default async function Page({ params }: { params: Promise<{ firmId: string }> }) {
  const { firmId } = await params;
  if (!z.uuid().safeParse(firmId).success) notFound();
  return <FirmPrivacyPage key={firmId} firmId={firmId} />;
}
