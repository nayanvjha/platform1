import { notFound } from 'next/navigation';
import { z } from 'zod';
import { QuoteDetails } from '@/components/member/QuoteSetup';

export default async function Page({ params }: { params: Promise<{ firmId: string }> }) {
  const { firmId } = await params;
  if (!z.uuid().safeParse(firmId).success) notFound();
  return <QuoteDetails key={firmId} firmId={firmId} />;
}
