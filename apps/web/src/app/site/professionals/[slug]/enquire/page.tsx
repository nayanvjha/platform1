import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ConsultationForm } from '@/components/consultation/ConsultationForm';
import { loadProfile } from '@/lib/public-pages';

export const metadata: Metadata = {
  title: { absolute: 'Request a consultation | Tatva' },
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

/** HZ-09 FR-6: the consultation request to one professional (behind `mvx_consultation`). */
export default async function EnquirePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const read = await loadProfile(slug);
  if (read.kind !== 'ok') notFound();
  const p = read.data;
  return <ConsultationForm professionalId={p.id} professionalName={p.display_name} slug={p.slug} />;
}
