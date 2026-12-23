import { QUOTE_BUILDER_WORDS } from '@tatva/contracts';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { HOMES } from '@/components/community/homes-copy';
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
      {features.quoteDocument ? (
        <p>
          <Link href="/pro/quotes">{QUOTE_BUILDER_WORDS.list}</Link>
        </p>
      ) : null}
      {features.photoQuestions ? (
        <p>
          <Link href="/pro/questions">{HOMES.proTitle}</Link>
        </p>
      ) : null}
      <ProPipeline thread={features.proThread === true} />
      <MyTrustBadges />
    </>
  );
}
