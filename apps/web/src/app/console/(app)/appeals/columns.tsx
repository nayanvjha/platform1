import type { AdminAppeal } from '@tatva/contracts';
import Link from 'next/link';
import content from '@/components/admin/content.module.css';
import type { Column } from '@/components/ui/DataTable';
import { StatusPill } from '@/components/ui/Status';
import {
  blockedLine,
  caseTargetWord,
  decisionWord,
  noticesText,
  OUTCOME_WORD,
} from '@/lib/appeals';
import { dueText, shortId } from '@/lib/content-model';

type Role = 'ops' | 'support' | 'super_admin';

/** The block in a few words; the case says it in full. */
const shortBlock = (a: AdminAppeal, role: Role) =>
  role === 'support'
    ? 'Requires Ops role'
    : a.original_staff
      ? 'Someone else must decide'
      : 'Cannot be decided here';

export function AppealPill({ appeal }: { appeal: Pick<AdminAppeal, 'outcome'> }) {
  if (appeal.outcome)
    return <StatusPill tone="neutral" icon="status-success" label={OUTCOME_WORD[appeal.outcome]} />;
  return <StatusPill tone="warning" icon="status-pending" label="Waiting" />;
}

/** Appeals, oldest waiting first: what, the first decision and who made it, when, and where it stands. */
export function appealColumns(role: Role | null): Column<AdminAppeal>[] {
  return [
    {
      key: 'target',
      label: 'Content',
      render: (a) => {
        const what = `${caseTargetWord(a.target_type)} ${shortId(a.target_id)}`;
        // The case holds the member's own words, which Support may not open.
        return role === null || role === 'support' ? (
          what
        ) : (
          <Link href={`/appeals/${a.id}`}>{what}</Link>
        );
      },
    },
    {
      key: 'decision',
      label: 'First decision',
      wrap: true,
      render: (a) => (
        <span className={content.stack}>
          <span>{decisionWord(a)}</span>
          <span>
            {dueText(a.decided_at)}, {a.original_staff?.name ?? 'staff member not recorded'}
          </span>
          {a.earlier_rights_notices ? <span>{noticesText(a.earlier_rights_notices)}</span> : null}
        </span>
      ),
    },
    { key: 'asked', label: 'Appealed', wide: true, render: (a) => dueText(a.created_at) },
    {
      key: 'status',
      label: 'Status',
      wrap: true,
      render: (a) => (
        <span className={content.stack}>
          <AppealPill appeal={a} />
          {role && blockedLine(a, role) ? <span>{shortBlock(a, role)}</span> : null}
        </span>
      ),
    },
  ];
}
