import { AdminAppealList } from '@tatva/contracts';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/admin/PageHeader';
import { DataTable, loadFailed } from '@/components/ui/DataTable';
import { adminGet } from '@/lib/admin-api';
import { hrefWith, pageOf, param } from '@/lib/admin-list';
import { requireStaff, signInAgain } from '@/lib/admin-session';
import { appealColumns } from './columns';

export const metadata: Metadata = { title: 'Appeals' };

type Search = Record<string, string | string[] | undefined>;

/**
 * PT-10 part 3 (AC-5): members' appeals, the longest waiting first. The member's words are never
 * here: they open on the case, after an access reason. While `mvx_moderation_appeals` is off the
 * API answers 404 and the page says so.
 */
export default async function AppealsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const me = await requireStaff();
  const sp = await searchParams;
  const res = await adminGet('/appeals', AdminAppealList);
  if (!res.ok && res.status === 401) await signInAgain(res.ended ?? null);
  const off = !res.ok && res.status === 404;
  const page = res.ok ? pageOf(res.data.data, Number(param(sp.page) ?? 1)) : null;
  const here = (n?: number) => hrefWith('/appeals', { page: n });
  return (
    <>
      <PageHeader eyebrow="Waiting on us" title="Appeals" />
      <DataTable
        caption="Appeals, longest waiting first"
        columns={appealColumns(me.role)}
        rows={page?.rows ?? []}
        rowKey={(a) => a.id}
        state={page || off ? 'ready' : 'error'}
        resultCount={res.ok ? `${res.data.open_count} waiting` : null}
        empty={
          off
            ? {
                kind: 'cleared',
                title: 'Appeals are switched off.',
                line: 'They appear here once the appeals switch is on.',
              }
            : {
                kind: 'cleared',
                title: 'No appeals.',
                line: 'When a member asks for a second look at a decision, it appears here.',
              }
        }
        error={loadFailed("We couldn't load appeals.", here())}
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
