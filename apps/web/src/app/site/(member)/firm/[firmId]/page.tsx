import { notFound } from 'next/navigation';
import { z } from 'zod';
import { FirmPage } from '@/components/member/firm/FirmPage';
import { siteFeatures } from '@/lib/site-features';

export default async function Page({ params }: { params: Promise<{ firmId: string }> }) {
  const { firmId } = await params;
  if (!z.uuid().safeParse(firmId).success) notFound();
  const { firmRates, firmCost, firmPrivacy, firmToday } = await siteFeatures();
  return (
    <FirmPage
      key={firmId}
      firmId={firmId}
      rates={firmRates}
      cost={firmCost}
      privacy={firmPrivacy}
      today={firmToday}
    />
  );
}
