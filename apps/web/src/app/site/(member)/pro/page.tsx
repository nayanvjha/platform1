import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { MyTrustBadges } from '@/components/member/MyTrustBadges';
import { ProPipeline } from '@/components/member/ProPipeline';
import { siteFeatures } from '@/lib/site-features';

export const metadata: Metadata = { title: { absolute: 'Leads | Tatva' } };

/** HZ-10 FR-7: the professional's home on the web (`mvx_pro_pipeline`, in the member shell). */
export default async function ProHome() {
  const features = await siteFeatures();
  if (!features.proPipeline) notFound();
  return (
    <>
      <ProPipeline thread={features.proThread === true} />
      <MyTrustBadges />
    </>
  );
}
