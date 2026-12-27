import { AdminLookRequestList, LookRequestStatus } from '@tatva/contracts';
import type { Metadata } from 'next';
import { FilterTabs } from '@/components/admin/FilterTabs';
import { PageHeader } from '@/components/admin/PageHeader';
import { DataTable, loadFailed } from '@/components/ui/DataTable';
import { adminGet } from '@/lib/admin-api';
import { hrefWith, pageOf, param } from '@/lib/admin-list';
import { requireStaff, signInAgain } from '@/lib/admin-session';
import { lookRequestColumns, STATUS_LABEL } from './columns';
import { LookRequestActions } from './LookRequestActions';

export const metadata: Metadata = { title: 'Look requests' };

type Search = Record<string, string | string[] | undefined>;

/**
 * INT-03 FR-8: what homeowners asked for when nobody fitted their look, longest waiting first. Staff
 * look for someone and reach the member through the person record; no professional is told from here.
 */
export default async function LookRequestsPage({
  searchParams,
}: {
  searchParams: Promise<Search>;
}) {
  await requireStaff();
  const sp = await searchParams;
  const status = LookRequestStatus.catch('new').parse(param(sp.status));
  const res = await adminGet(`/look-requests?status=${status}`, AdminLookRequestList);
  if (!res.ok && res.status === 401) await signInAgain(res.ended ?? null);
  const page = res.ok ? pageOf(res.data.data, Number(param(sp.page) ?? 1)) : null;
  const here = (n?: number) => hrefWith('/look-requests', { status, page: n });
  const total = res.ok ? res.data.counts[status] : 0;
  return (
    <>
      <PageHeader eyebrow="Waiting on us" title="Look requests" />
      <FilterTabs
        label="Status"
        current={status}
        tabs={LookRequestStatus.options.map((s) => ({
          value: s,
          label: STATUS_LABEL[s],
          href: hrefWith('/look-requests', { status: s }),
          count: res.ok ? res.data.counts[s] : undefined,
        }))}
      />
      <DataTable
        caption="Look requests, longest waiting first"
        columns={lookRequestColumns((r) => (
          <LookRequestActions request={r} />
        ))}
        rows={page?.rows ?? []}
        rowKey={(r) => r.id}
        state={page ? 'ready' : 'error'}
        resultCount={
          page
            ? total > page.total
              ? `The first ${page.total} of ${total}`
              : `${total} ${total === 1 ? 'request' : 'requests'}`
            : null
        }
        empty={{
          kind: 'cleared',
          title: `No ${STATUS_LABEL[status].toLowerCase()} requests.`,
          line: 'When nobody fits a look, a homeowner can tell us what they need. It appears here.',
        }}
        error={loadFailed("We couldn't load the requests.", here())}
        pager={
          page
            ? {
                range: page.range,
                prevHref: page.hasPrev ? here(page.page - 1) : null,
                nextHref: page.hasNext ? here(page.page + 1) : null,
              }
            : undefined
        }
      />
    </>
  );
}
