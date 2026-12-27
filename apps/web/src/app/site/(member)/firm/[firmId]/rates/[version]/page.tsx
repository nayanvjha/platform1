import { notFound } from 'next/navigation';
import { z } from 'zod';
import { FirmRateBookPage } from '@/components/member/firm/FirmRatesPage';

const Ids = z.object({ firmId: z.uuid(), version: z.coerce.number().int().min(1).max(1_000) });

export default async function Page({
  params,
}: {
  params: Promise<{ firmId: string; version: string }>;
}) {
  const ids = Ids.safeParse(await params);
  if (!ids.success) notFound();
  return <FirmRateBookPage key={Object.values(ids.data).join()} {...ids.data} />;
}
