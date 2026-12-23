import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ProQuestions } from '@/components/community/Questions';
import { siteFeatures } from '@/lib/site-features';

export const metadata: Metadata = { title: { absolute: 'Questions about your photos | Tatva' } };

/** PT-09 FR-7: the professional's Questions (`mvx_photo_questions`, in the member shell). */
export default async function ProQuestionsPage() {
  const features = await siteFeatures();
  if (!features.photoQuestions) notFound();
  return <ProQuestions canPublish={features.photoAnswersPublic === true} />;
}
