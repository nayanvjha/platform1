import { notFound } from 'next/navigation';
import { z } from 'zod';
import { FirmRatesPage } from '@/components/member/firm/FirmRatesPage';

export default async function Page({ params }: { params: Promise<{ firmId: string }> }) {
  const { firmId } = await params;
  if (!z.uuid().safeParse(firmId).success) notFound();
  return <FirmRatesPage key={firmId} firmId={firmId} />;
}
