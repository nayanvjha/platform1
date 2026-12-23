import type { AdminJobReview, ReviewDecision, ReviewDisputeReason } from '@tatva/contracts';
import type { ReactNode } from 'react';
import content from '@/components/admin/content.module.css';
import type { Column } from '@/components/ui/DataTable';
import { StatusPill } from '@/components/ui/Status';
import { longDate } from '@/lib/admin-list';
import { dueText } from '@/lib/content-model';

/** Why the professional disputed a review, in staff words. */
export const DISPUTE_REASON_LABEL: Record<ReviewDisputeReason, string> = {
  not_their_job: 'Not their job',
  abusive: 'Abusive',
  private_data: 'Shows private details',
  factually_wrong: 'Factually wrong',
};

/** The reason recorded with a staff decision. */
export const DECISION_REASON_LABEL: Record<ReviewDecision['reason_code'], string> = {
  not_their_job: 'Not their job',
  abusive: 'Abusive',
  private_data: 'Shows private details',
  factually_wrong: 'Factually wrong',
  spam: 'Spam',
  staff_restored: 'Checked and fine',
  other: 'Other (say in the note)',
};

/** Where a review stands: a dispute waiting is the warning; held is info; removed is neutral. */
export function ReviewStatusPill({ review }: { review: AdminJobReview }) {
  if (review.dispute?.status === 'open')
    return <StatusPill tone="warning" icon="status-attention" label="Disputed" />;
  if (review.status === 'held')
    return <StatusPill tone="info" icon="status-pending" label="Held" />;
  if (review.status === 'removed')
    return <StatusPill tone="neutral" icon="status-success" label="Removed" />;
  return <StatusPill tone="neutral" icon="status-success" label="Published" />;
}

const MILESTONE_WORD: Record<string, string> = {
  planned: 'Planned',
  in_progress: 'In progress',
  submitted: 'Waiting for the homeowner',
  confirmed: 'Confirmed',
  issue_raised: 'Issue raised',
};

/** The job's title, and its dates and milestones as the record holds them, to weigh a dispute. */
function JobCell({ review: { project_title, job } }: { review: AdminJobReview }) {
  if (!job) return <>{project_title}</>;
  return (
    <span className={content.stack}>
      <span>{project_title}</span>
      <details>
        <summary>Job record</summary>
        {job.accepted_at ? <p>Agreed {longDate(job.accepted_at)}</p> : null}
        <p>{job.closed_at ? `Closed ${longDate(job.closed_at)}` : 'Not closed yet'}</p>
        {job.milestones.length === 0 ? (
          <p>No milestones on this job.</p>
        ) : (
          <ol>
            {job.milestones.map((m, i) => (
              <li key={i}>
                {m.title}: {MILESTONE_WORD[m.status] ?? m.status}, due{' '}
                {longDate(`${m.due_date}T06:30:00Z`)}
                {m.confirmed_at ? `, confirmed ${longDate(m.confirmed_at)}` : ''}
              </li>
            ))}
          </ol>
        )}
      </details>
    </span>
  );
}

/**
 * HZ-05 review moderation columns (SCR-82): the job, the rating and the words (with how many times
 * they were edited), why it is here (the dispute reason or the hold reason), when, and status.
 */
export function reviewColumns(
  actions: ((r: AdminJobReview) => ReactNode) | null,
): Column<AdminJobReview>[] {
  return [
    { key: 'job', label: 'Job', wrap: true, render: (r) => <JobCell review={r} /> },
    {
      key: 'review',
      label: 'Review',
      wrap: true,
      render: (r) => (
        <span className={content.stack}>
          <span>
            {r.rating} of 5{r.title ? `: ${r.title}` : ''}
          </span>
          <span>{r.body}</span>
          {r.edits.length > 0 ? (
            <details>
              <summary>Edited {r.edits.length === 1 ? 'once' : `${r.edits.length} times`}</summary>
              <ol>
                {r.edits.map((e) => (
                  <li key={e.edited_at}>
                    Before {longDate(e.edited_at)}: {e.previous_rating} of 5
                    {e.previous_title ? `, ${e.previous_title}` : ''}. {e.previous_body}
                  </li>
                ))}
              </ol>
            </details>
          ) : null}
        </span>
      ),
    },
    {
      key: 'why',
      label: 'Why it is here',
      wrap: true,
      render: (r) =>
        r.dispute?.status === 'open' ? (
          <span className={content.stack}>
            <span>Disputed: {DISPUTE_REASON_LABEL[r.dispute.reason_code]}</span>
            {r.dispute.note ? <span>{r.dispute.note}</span> : null}
          </span>
        ) : (
          (r.status_reason ?? 'Held')
        ),
    },
    {
      key: 'when',
      label: 'Since',
      wide: true,
      render: (r) => dueText(r.dispute?.created_at ?? r.created_at),
    },
    { key: 'status', label: 'Status', render: (r) => <ReviewStatusPill review={r} /> },
    ...(actions ? [{ key: 'actions', label: 'Actions', render: actions }] : []),
  ];
}
