import { DIRECTORY_BUDGET_LABEL, type AdminLookRequest } from '@tatva/contracts';
import Link from 'next/link';
import type { ReactNode } from 'react';
import content from '@/components/admin/content.module.css';
import type { Column } from '@/components/ui/DataTable';
import { StatusPill } from '@/components/ui/Status';
import { dueText } from '@/lib/content-model';

export const STATUS_LABEL: Record<AdminLookRequest['status'], string> = {
  new: 'New',
  contacted: 'Contacted',
  closed: 'Closed',
};

/** The slug as a name: "navi-mumbai" is "Navi Mumbai". */
export const cityName = (slug: string) =>
  slug.replace(
    /(^|-)([a-z])/g,
    (_m, dash: string, c: string) => `${dash ? ' ' : ''}${c.toUpperCase()}`,
  );

/**
 * INT-03 FR-8: who asked (a link to the person record, where a phone number needs a reason), what
 * they need, since when and where it stands.
 */
export function lookRequestColumns(
  actions: ((r: AdminLookRequest) => ReactNode) | null,
): Column<AdminLookRequest>[] {
  return [
    {
      key: 'member',
      label: 'Member',
      render: (r) => <Link href={`/people/${r.member.id}`}>{r.member.name ?? 'No name'}</Link>,
    },
    {
      key: 'need',
      label: 'What they need',
      wrap: true,
      render: (r) => (
        <span className={content.stack}>
          <span>Looking for: {r.trade ?? 'not recorded'}</span>
          <span>Looks: {r.styles.join(', ') || 'not chosen'}</span>
          <span>
            Budget: {r.budget_band ? DIRECTORY_BUDGET_LABEL[r.budget_band] : 'not chosen'}
          </span>
          <span>City: {r.city ? cityName(r.city) : 'not chosen'}</span>
          {r.note ? <span>Note: {r.note}</span> : null}
        </span>
      ),
    },
    { key: 'asked', label: 'Asked', wide: true, render: (r) => dueText(r.created_at) },
    {
      key: 'status',
      label: 'Status',
      wrap: true,
      render: (r) => (
        <span className={content.stack}>
          <StatusPill
            tone={r.status === 'new' ? 'warning' : 'neutral'}
            icon={r.status === 'new' ? 'status-pending' : 'status-success'}
            label={STATUS_LABEL[r.status]}
          />
          {r.handled_at ? (
            <span>
              {r.handled_by}, {dueText(r.handled_at)}
            </span>
          ) : null}
        </span>
      ),
    },
    ...(actions ? [{ key: 'actions', label: 'Actions', render: actions }] : []),
  ];
}
