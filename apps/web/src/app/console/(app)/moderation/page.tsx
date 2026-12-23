import {
  ModerationCaseList,
  ModerationCasesQuery,
  ModerationCaseTarget,
  RemovalKind,
  ReportReason,
} from '@tatva/contracts';
import type { Metadata } from 'next';
import { FilterTabs } from '@/components/admin/FilterTabs';
import { PageHeader } from '@/components/admin/PageHeader';
import styles from '@/components/admin/console.module.css';
import { Button } from '@/components/ui/Button';
import { DataTable, loadFailed } from '@/components/ui/DataTable';
import { SelectField } from '@/components/ui/Field';
import { adminGet } from '@/lib/admin-api';
import { hrefWith, param } from '@/lib/admin-list';
import { requireStaff, signInAgain } from '@/lib/admin-session';
import { caseTargetWord } from '@/lib/appeals';
import { REMOVAL_KIND } from '@/lib/content-model';
import { REASON_WORD } from '@/lib/moderation';
import { moderationColumns } from './columns';

export const metadata: Metadata = { title: 'All cases' };

type Search = Record<string, string | string[] | undefined>;

const PATH = '/moderation';
const TABS = [
  { label: 'All', kind: undefined, overdue: undefined, value: 'all' },
  { label: 'Reports', kind: 'report', overdue: undefined, value: 'report' },
  { label: 'Removal requests', kind: 'removal', overdue: undefined, value: 'removal' },
  { label: 'Overdue', kind: undefined, overdue: 'true', value: 'overdue' },
] as const;

const REASONS = [
  ...ReportReason.options.map((r) => [r, REASON_WORD[r]] as const),
  // `other` is both a report reason and a removal kind.
  ...RemovalKind.options.filter((k) => k !== 'other').map((k) => [k, REMOVAL_KIND[k]] as const),
];

/**
 * PT-10 part 3 (FR-7): reports and removal requests in one list, the nearest clock first, filtered
 * by target, reason and overdue. The address is the state. Each case still opens, and is decided,
 * where it always was.
 */
export default async function ModerationPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireStaff();
  const sp = await searchParams;
  // A hand-edited or old address shows the whole queue instead of an error.
  const asked = ModerationCasesQuery.safeParse({
    kind: param(sp.kind),
    target_type: param(sp.target_type),
    reason: param(sp.reason),
    overdue: param(sp.overdue),
    cursor: param(sp.cursor),
  });
  const { cursor, ...filters } = asked.success ? asked.data : {};
  const res = await adminGet(
    hrefWith('/moderation-queue', { ...filters, cursor }),
    ModerationCaseList,
  );
  if (!res.ok && res.status === 401) await signInAgain(res.ended ?? null);
  const off = !res.ok && res.status === 404;
  const here = (extra: Record<string, string | undefined> = {}) =>
    hrefWith(PATH, { ...filters, ...extra });
  const tab = filters.overdue === 'true' ? 'overdue' : (filters.kind ?? 'all');
  const filtered = Object.values(filters).some((v) => v !== undefined);
  const n = res.ok ? res.data.data.length : 0;
  const more = res.ok && res.data.next_cursor !== null;

  return (
    <>
      <PageHeader eyebrow="Waiting on us" title="All cases" />
      <FilterTabs
        label="Filter by type"
        current={tab}
        tabs={TABS.map((t) => ({
          href: here({ kind: t.kind, overdue: t.overdue }),
          label: t.label,
          value: t.value,
          count: t.value === 'overdue' && res.ok ? res.data.overdue_count : undefined,
        }))}
      />
      <form method="get" action={PATH} className={styles.filters} aria-label="Case filter">
        {filters.kind ? <input type="hidden" name="kind" value={filters.kind} /> : null}
        {filters.overdue ? <input type="hidden" name="overdue" value={filters.overdue} /> : null}
        <SelectField label="Content" name="target_type" defaultValue={filters.target_type ?? ''}>
          <option value="">Any content</option>
          {ModerationCaseTarget.options.map((t) => (
            <option key={t} value={t}>
              {caseTargetWord(t)}
            </option>
          ))}
        </SelectField>
        <SelectField label="Why" name="reason" defaultValue={filters.reason ?? ''}>
          <option value="">Any reason</option>
          {REASONS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <Button type="submit" variant="secondary">
          Show
        </Button>
      </form>
      <DataTable
        caption="Reports and removal requests, nearest due first"
        columns={moderationColumns()}
        rows={res.ok ? res.data.data : []}
        rowKey={(c) => `${c.kind}:${c.id}`}
        state={res.ok || off ? 'ready' : 'error'}
        resultCount={
          res.ok ? (more || cursor ? `${n} shown` : `${n} ${n === 1 ? 'case' : 'cases'}`) : null
        }
        empty={
          off
            ? {
                kind: 'cleared',
                title: 'This list is switched off.',
                line: 'Use Reports and Removal requests until the appeals switch is on.',
              }
            : {
                kind: filtered ? 'filtered' : 'cleared',
                title: filtered ? 'No cases match.' : 'Nothing is waiting.',
                line: 'Reports and removal requests appear here together.',
              }
        }
        error={loadFailed("We couldn't load the cases.", here())}
        pager={
          res.ok && (more || cursor)
            ? {
                range: `${n} shown`,
                prevHref: cursor ? here() : null,
                nextHref: more ? here({ cursor: res.data.next_cursor ?? undefined }) : null,
              }
            : undefined
        }
      />
    </>
  );
}
