import { PublicPublication } from '@tatva/contracts';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { NotAvailable } from '@/components/states/NotAvailable';
import { PUBLICATION_COPY as C } from '@/components/publications/publication-copy';
import { PublicationView } from '@/components/publications/PublicationView';
import { publicRead } from '@/lib/public-api';
import { siteFeatures } from '@/lib/site-features';

/**
 * PT-08 (`mvx_publish_v2` and `mvx_member_publish`, both off): a board or a Tatva AI concept a member published, opened
 * from a shared link with no sign-in. The API decides everything: a private, withdrawn, held or
 * unknown page, or publishing switched off, answers one 404 here with "This link is private or has
 * expired". Member pages are never indexed (FR-7; the proxy also sends `X-Robots-Tag: noindex`).
 */
const NEUTRAL: Metadata = {
  title: { absolute: `${C.page_title} | Tatva` },
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One read for the page and its preview card. */
const read = cache((id: string) => publicRead(`/publications/${id}/public`, PublicPublication));

/**
 * FR-6: the card WhatsApp shows: the title, the display name, and for a concept its picture and
 * label. A page that is not live says nothing about what it was.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const res = UUID.test(id) ? await read(id) : null;
  if (res?.kind !== 'ok') return NEUTRAL;
  const { title, display_name, items } = res.data;
  const picture = items.find((i) => i.kind === 'picture');
  const description = C.preview(display_name, picture?.label ?? null);
  const images = picture ? [{ url: picture.url, alt: `${title}. ${picture.label}` }] : [];
  return {
    ...NEUTRAL,
    title: { absolute: `${title} | Tatva` },
    description,
    openGraph: { siteName: 'Tatva', type: 'website', locale: 'en_IN', title, description, images },
    twitter: { card: picture ? 'summary_large_image' : 'summary', title, description, images },
  };
}

export default async function PublicationRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const res = await read(id);
  if (res.kind === 'ok') {
    // PT-09 FR-4: a board can be followed while following is switched on.
    const { communityFollows = false } = await siteFeatures();
    return <PublicationView data={res.data} canFollow={communityFollows} />;
  }
  if (res.kind === 'gone' || (res.kind === 'failed' && res.status >= 400 && res.status < 500)) {
    notFound();
  }
  return (
    <NotAvailable title={C.failed} code="UNAVAILABLE" action={<a href="/">{C.make_own}</a>}>
      {C.failed_help}
    </NotAvailable>
  );
}
