import { AdminReviewList, AppFeatures } from '@tatva/contracts';
import type { Metadata } from 'next';
import Link from 'next/link';
import { AI_POLICY_HREF, AI_POLICY_LINK, queueAgeText } from '@/content/console/ai-policy';
import { FilterTabs } from '@/components/admin/FilterTabs';
import { PageHeader } from '@/components/admin/PageHeader';
import { DataTable, loadFailed } from '@/components/ui/DataTable';
import { adminGet, publicGet } from '@/lib/admin-api';
import { hrefWith, pageAt, PAGE_SIZE, param, waitText } from '@/lib/admin-list';
import { requireStaff, signInAgain } from '@/lib/admin-session';
import { imageColumns } from './columns';
import { ReviewActions } from './ReviewActions';

export const metadata: Metadata = { title: 'Image review' };

const FILTERS = ['professionals', 'ai_designs', 'duplicates', 'declared_ai'] as const;

/**
 * Image review (D-RW-04, not a designed screen): every profile and portfolio image waits here
 * until Operations approve it, because launch runs without an automated moderator. Drawn in the
 * ADM-21 queue pattern: oldest first, the count in the toolbar, pages of 50, the four table
 * states. Support can look; Operations and Super admin decide. MB-6 adds the Duplicates tab:
 * images whose bytes or perceptual hash match another owner's image (prompt 07 section 5.3).
 */
export default async function ImageReviewPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const me = await requireStaff();
  const sp = await searchParams;
  // SMC-07 C: the tab exists only while the labels are switched on; off, the address lists everything.
  const features = await publicGet('/app/features', AppFeatures);
  const labels = features?.flags.smc_provenance_labels?.state === 'on';
  const filter = FILTERS.find((f) => f === param(sp.filter) && (f !== 'declared_ai' || labels));
  const duplicates = filter === 'duplicates';
  const declared = filter === 'declared_ai';
  const n = Math.max(1, Math.floor(Number(param(sp.page) ?? 1)) || 1);
  // The server reads the queue in parts: every waiting image has a page here, however long it is.
  const offset = (n - 1) * PAGE_SIZE || undefined;
  const res = await adminGet(hrefWith('/files/review', { filter, offset }), AdminReviewList);
  if (!res.ok && res.status === 401) await signInAgain(res.ended ?? null);
  const canDecide = me.role === 'ops' || me.role === 'super_admin';
  const page = res.ok ? pageAt(res.data.data, n, res.data.total) : null;
  const total = res.ok ? res.data.total : 0;
  return (
    <>
      <PageHeader eyebrow="Waiting on us" title="Image review" />
      {/* W1.03: how long the queue has waited, and the rules the review applies. */}
      <p>
        {res.ok ? queueAgeText(res.data.oldest_waiting_at, (iso) => waitText(iso)) : null}{' '}
        <Link href={AI_POLICY_HREF}>{AI_POLICY_LINK}</Link>
      </p>
      <FilterTabs
        label="Filter images"
        current={filter ?? 'all'}
        tabs={[
          { href: '/images', label: 'All', value: 'all' },
          {
            href: '/images?filter=professionals',
            label: 'Professional photos',
            value: 'professionals',
          },
          { href: '/images?filter=ai_designs', label: 'Tatva AI designs', value: 'ai_designs' },
          { href: '/images?filter=duplicates', label: 'Duplicates', value: 'duplicates' },
          ...(labels
            ? [
                {
                  href: '/images?filter=declared_ai',
                  label: 'Declared by the file',
                  value: 'declared_ai',
                },
              ]
            : []),
        ]}
      />
      <DataTable
        caption="Images waiting for review, oldest first"
        columns={imageColumns((i) => (
          <ReviewActions item={i} canDecide={canDecide} />
        ))}
        rows={page?.rows ?? []}
        rowKey={(i) => i.file_id}
        state={page ? 'ready' : 'error'}
        resultCount={page ? `${total} waiting` : null}
        empty={
          duplicates
            ? {
                kind: 'cleared',
                title: 'No possible duplicates waiting.',
                line: 'Images that match another account\u2019s image appear here.',
              }
            : declared
              ? {
                  kind: 'cleared',
                  title: 'No waiting image declares how it was made.',
                  line: 'Images whose own file names a generating tool appear here. Most files say nothing.',
                }
              : {
                  kind: 'cleared',
                  title: 'No images waiting.',
                  line: 'New profile and portfolio images appear here until someone approves them.',
                }
        }
        error={loadFailed("We couldn't load images.", hrefWith('/images', { filter }))}
        pager={
          page
            ? {
                range: page.range,
                prevHref: page.hasPrev
                  ? hrefWith('/images', { filter, page: page.page - 1 })
                  : null,
                nextHref: page.hasNext
                  ? hrefWith('/images', { filter, page: page.page + 1 })
                  : null,
              }
            : undefined
        }
      />
    </>
  );
}
