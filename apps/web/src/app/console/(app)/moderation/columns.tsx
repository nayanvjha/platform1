import type { ModerationCase } from '@tatva/contracts';
import Link from 'next/link';
import content from '@/components/admin/content.module.css';
import type { Column } from '@/components/ui/DataTable';
import { StatusPill } from '@/components/ui/Status';
import { caseReasonWord, caseTargetWord, noticesText } from '@/lib/appeals';
import { dueText, shortId } from '@/lib/content-model';

const STATUS_WORD: Record<ModerationCase['status'], string> = {
  open: 'Open',
  in_review: 'In review',
  acknowledged: 'Acknowledged',
  resolved: 'Resolved',
  actioned: 'Actioned',
  dismissed: 'Dismissed',
};

/** Where the case opens: a report has its own page, a removal request its row of actions. */
export const caseHref = (c: ModerationCase) =>
  c.kind === 'removal'
    ? `/removal-requests${c.overdue ? '?status=overdue' : ''}`
    : `/reports/${c.id}${c.target_type === 'message' ? '?t=message' : ''}`;

export function moderationColumns(): Column<ModerationCase>[] {
  return [
    {
      key: 'target',
      label: 'Content',
      render: (c) => (
        <Link href={caseHref(c)}>{`${caseTargetWord(c.target_type)} ${shortId(c.target_id)}`}</Link>
      ),
    },
    {
      key: 'reason',
      label: 'Why',
      wrap: true,
      render: (c) => (
        <span className={content.stack}>
          <span>{caseReasonWord(c)}</span>
          {c.kind === 'report' && c.open_reports_on_target > 1 ? (
            <span>{c.open_reports_on_target} reports</span>
          ) : null}
          {c.kind === 'removal' && c.earlier_rights_notices ? (
            <span>{noticesText(c.earlier_rights_notices)}</span>
          ) : null}
          {c.kind === 'removal' && c.counter_notice_at ? <span>The member answered it</span> : null}
        </span>
      ),
    },
    {
      key: 'kind',
      label: 'Type',
      wide: true,
      render: (c) => (c.kind === 'report' ? 'Report' : 'Removal request'),
    },
    { key: 'due', label: 'Due', render: (c) => dueText(c.due_at) },
    {
      key: 'status',
      label: 'Status',
      render: (c) =>
        c.overdue ? (
          <StatusPill tone="danger" icon="status-attention" label="Overdue" />
        ) : (
          <StatusPill
            tone={c.status === 'open' ? 'warning' : 'info'}
            icon={c.status === 'open' ? 'inbox' : 'status-pending'}
            label={STATUS_WORD[c.status]}
          />
        ),
    },
  ];
}
