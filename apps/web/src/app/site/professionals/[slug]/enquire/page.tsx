import { type EnquiryLookInput, LookResults } from '@tatva/contracts';
import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { ConsultationForm } from '@/components/consultation/ConsultationForm';
import { replyTime } from '@/components/consultation/consultation-copy';
import {
  conceptFrom,
  enquireHref,
  lookFrom,
  lookOf,
  notesFrom,
  projectFrom,
} from '@/lib/enquiry-look';
import { publicPost } from '@/lib/public-api';
import { loadProfile } from '@/lib/public-pages';
import { readAppFeatures, siteFeatures } from '@/lib/site-features';

export const metadata: Metadata = {
  title: { absolute: 'Request a consultation | Tatva' },
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

/** HZ-09 FR-6: the consultation request to one professional (404 while `mvx_consultation` is off). */
export default async function EnquirePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { slug } = await params;
  const features = await siteFeatures();
  if (!features.consultation) notFound();
  const query = await searchParams;
  const asked = lookFrom(query);
  const projectId = projectFrom(query);
  const conceptId = conceptFrom(query);
  const notes = notesFrom(query);
  const read = await loadProfile(slug);
  if (read.kind === 'moved')
    permanentRedirect(enquireHref(read.slug, asked, projectId, conceptId, notes));
  if (read.kind === 'failed') throw new Error('profile_unavailable');
  if (read.kind !== 'ok') notFound();
  const p = read.data;
  const look = asked ? await readLook(asked) : null;
  return (
    <ConsultationForm
      professionalId={p.id}
      professionalName={p.display_name}
      slug={p.slug}
      replies={replyTime(p.first_reply_median_s)}
      sample={p.is_sample}
      share={features.consultationShare === true}
      concepts={features.consultationConcepts === true}
      look={look}
      projectId={projectId}
      conceptId={conceptId}
      notesFrom={notes}
      prefill={features.consultationPrefill === true}
    />
  );
}

/**
 * INT-03 FR-6: what the ids stand for, so the member sees exactly what will be sent. Null while
 * `mvx_look_search` is off or when nothing they name is public any more.
 */
async function readLook(asked: EnquiryLookInput) {
  if ((await readAppFeatures())?.flags.mvx_look_search?.state !== 'on') return null;
  const read = await publicPost(
    '/professionals/for-look',
    {
      ...(asked.portfolio_image_id ? { portfolio_image_id: asked.portfolio_image_id } : {}),
      style_ids: asked.style_ids ?? [],
    },
    LookResults,
  );
  if (read.kind !== 'ok') return null;
  const send = lookOf(asked.source, read.data);
  if (!send) return null;
  return {
    send,
    shown: {
      image: read.data.look_image?.image ?? null,
      styles: read.data.applied.styles.map((s) => s.name),
      credit: null,
    },
  };
}
