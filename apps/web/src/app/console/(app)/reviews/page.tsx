import { AdminJobReviewList, CLIENT_FEATURE } from '@tatva/contracts';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/admin/PageHeader';
import { DataTable, loadFailed } from '@/components/ui/DataTable';
import { adminGet } from '@/lib/admin-api';
import { hrefWith, pageOf, param } from '@/lib/admin-list';
import { requireStaff, signInAgain } from '@/lib/admin-session';
import { reviewColumns } from './columns';
import { ReviewRowActions } from './ReviewActions';

export const metadata: Metadata = { title: 'Reviews' };

type Search = Record<string, string | string[] | undefined>;

/**
 * Review moderation (HZ-05, SCR-82): held and disputed reviews, oldest first, each with its job, the
 * words, how often it was edited and why it is here. Operations publish, hold or remove with a reason
 * code. While `mvx_reviews` is off the API answers 404 and the page says the feature is off.
 */
export default async function ReviewsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireStaff();
  const sp = await searchParams;
  const res = await adminGet('/reviews', AdminJobReviewList, CLIENT_FEATURE.reviewJob);
  if (!res.ok && res.status === 401) await signInAgain(res.ended ?? null);
  const off = !res.ok && res.status === 404;
  const canAct = me.role !== 'support';
  const page = res.ok ? pageOf(res.data.data, Number(param(sp.page) ?? 1)) : null;
  const here = (extra: Record<string, string | number | undefined> = {}) =>
    hrefWith('/reviews', extra);

  return (
    <>
      <PageHeader eyebrow="Waiting on us" title="Reviews" />
      <DataTable
        caption="Held and disputed reviews, oldest first"
        columns={reviewColumns((r) => (
          <ReviewRowActions review={r} canAct={canAct} />
        ))}
        rows={page?.rows ?? []}
        rowKey={(r) => r.id}
        state={page || off ? 'ready' : 'error'}
        resultCount={page ? `${page.total} ${page.total === 1 ? 'review' : 'reviews'}` : null}
        empty={
          off
            ? {
                kind: 'cleared',
                title: 'Reviews are switched off.',
                line: 'They appear here once the reviews switch is on.',
              }
            : {
                kind: 'cleared',
                title: 'No reviews to decide.',
                line: 'Held and disputed reviews appear here.',
              }
        }
        error={loadFailed("We couldn't load reviews.", here())}
        pager={
          page
            ? {
                range: page.range,
                prevHref: page.hasPrev ? here({ page: page.page - 1 }) : null,
                nextHref: page.hasNext ? here({ page: page.page + 1 }) : null,
              }
            : undefined
        }
      />
    </>
  );
}
