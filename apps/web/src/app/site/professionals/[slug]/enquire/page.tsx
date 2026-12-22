import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { ConsultationForm } from '@/components/consultation/ConsultationForm';
import { replyTime } from '@/components/consultation/consultation-copy';
import { loadProfile } from '@/lib/public-pages';
import { siteFeatures } from '@/lib/site-features';

export const metadata: Metadata = {
  title: { absolute: 'Request a consultation | Tatva' },
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

/** HZ-09 FR-6: the consultation request to one professional (404 while `mvx_consultation` is off). */
export default async function EnquirePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const features = await siteFeatures();
  if (!features.consultation) notFound();
  const read = await loadProfile(slug);
  if (read.kind === 'moved') permanentRedirect(`/professionals/${read.slug}/enquire`);
  if (read.kind === 'failed') throw new Error('profile_unavailable');
  if (read.kind !== 'ok') notFound();
  const p = read.data;
  return (
    <ConsultationForm
      professionalId={p.id}
      professionalName={p.display_name}
      slug={p.slug}
      replies={replyTime(p.first_reply_median_s)}
      share={features.consultationShare === true}
      concepts={features.consultationConcepts === true}
      prefill={features.consultationPrefill === true}
    />
  );
}
