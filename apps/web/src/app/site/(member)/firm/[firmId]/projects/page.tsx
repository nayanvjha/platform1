import { notFound } from 'next/navigation';
import { z } from 'zod';
import { FirmDesignsPage } from '@/components/member/firm/CostPage';

export default async function Page({ params }: { params: Promise<{ firmId: string }> }) {
  const { firmId } = await params;
  if (!z.uuid().safeParse(firmId).success) notFound();
  return <FirmDesignsPage key={firmId} firmId={firmId} />;
}
