import { PublicPublication } from '@tatva/contracts';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { NotAvailable } from '@/components/states/NotAvailable';
import { PUBLICATION_COPY as C } from '@/components/publications/publication-copy';
import { PublicationView } from '@/components/publications/PublicationView';
import { publicRead } from '@/lib/public-api';

/**
 * PT-08 (`mvx_publish_v2` and `mvx_member_publish`, both off): a board a member published, opened
 * from a shared link with no sign-in. The API decides everything: a private, withdrawn, held or
 * unknown page, or publishing switched off, answers one 404 here with "This link is private or has
 * expired". Member pages are never indexed (FR-7; the proxy also sends `X-Robots-Tag: noindex`).
 */
export const metadata: Metadata = {
  title: { absolute: `${C.page_title} | Tatva` },
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function PublicationRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const res = await publicRead(`/publications/${id}/public`, PublicPublication);
  if (res.kind === 'ok') return <PublicationView data={res.data} />;
  if (res.kind === 'gone' || (res.kind === 'failed' && res.status >= 400 && res.status < 500)) {
    notFound();
  }
  return (
    <NotAvailable title={C.failed} code="UNAVAILABLE" action={<a href="/">{C.make_own}</a>}>
      {C.failed_help}
    </NotAvailable>
  );
}
