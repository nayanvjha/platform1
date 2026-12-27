'use client';

import { ProjectList, type ProjectSummary } from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { ErrorPanel } from '@tatva/ui-web/states/ErrorPanel';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { dayText } from '@/lib/job-estimate';
import { memberFetch } from '@/lib/member-api';
import { signInFor } from '@/lib/member-shell';
import { inr } from '@/lib/project-record-admin';
import { FinishRegistration } from './FinishRegistration';
import styles from './quote.module.css';
import spine from './spine.module.css';

/** The phone's words (`apps/mobile/src/components/project-record/copy.ts`, LIST_JOB). */
export const PRO_JOBS_COPY = {
  title: 'All jobs',
  loading: 'Loading jobs',
  empty: 'No jobs yet. A job starts from a conversation with a client.',
  off: 'Jobs are not available for this account.',
  more: 'Show more',
  loadingMore: 'Loading',
  moreFailed: 'That did not load. Try again.',
  groups: {
    needs: 'Needs you',
    waiting: 'Waiting for client',
    active: 'Active',
    closed: 'Closed',
    cancelled: 'Cancelled',
  },
} as const;
const C = PRO_JOBS_COPY;
type Group = keyof typeof C.groups;
const ORDER: Group[] = ['needs', 'waiting', 'active', 'closed', 'cancelled'];

export function jobGroup(s: ProjectSummary): Group {
  if (s.status === 'closed') return 'closed';
  if (s.status === 'cancelled') return 'cancelled';
  if (s.needs_me.length > 0) return 'needs';
  return s.status === 'proposed' ? 'waiting' : 'active';
}

export function jobLine(s: ProjectSummary): string {
  const name = s.counterpart_name;
  if (s.status === 'cancelled') return `${name}. Cancelled ${dayText(s.updated_at)}`;
  if (s.status === 'closed') return `${name}. Closed ${dayText(s.updated_at)}`;
  if (s.needs_me.includes('send_estimate')) return `${name}. Send the quote`;
  if (s.status === 'proposed' && s.current_version)
    return `${name}. Version ${s.current_version} sent`;
  return s.current_total_paise === null
    ? `${name}. Quote not sent yet`
    : `${name}. Quote total ${inr(s.current_total_paise)}`;
}

const readJobs = (cursor: string | null) =>
  memberFetch(
    `/projects?limit=20${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    ProjectList,
  );

/** UX-07 FR-8: every job of the professional in one flat list, reached from Account. */
export function ProJobs() {
  const [rows, setRows] = useState<ProjectSummary[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [problem, setProblem] = useState<'failed' | 'off' | null>(null);
  const [more, setMore] = useState<'idle' | 'loading' | 'failed'>('idle');
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    void readJobs(null).then((r) => {
      if (!live) return;
      if (r.status === 401) return window.location.assign(signInFor('/account/jobs'));
      if (!r.ok) return setProblem(r.status === 404 || r.status === 403 ? 'off' : 'failed');
      setRows(r.data.data);
      setCursor(r.data.next_cursor);
    });
    return () => {
      live = false;
    };
  }, [tick]);

  async function loadMore() {
    if (more === 'loading') return;
    setMore('loading');
    const r = await readJobs(cursor);
    if (r.status === 401) return window.location.assign(signInFor('/account/jobs'));
    if (!r.ok) return setMore('failed');
    setMore('idle');
    setCursor(r.data.next_cursor);
    setRows((cur) => [
      ...(cur ?? []),
      ...r.data.data.filter((n) => !cur?.some((c) => c.id === n.id)),
    ]);
  }

  // A member with both roles also has their own home's jobs in this read; those are not clients.
  const mine = rows?.filter((s) => s.my_side === 'professional') ?? [];
  return (
    <article className={spine.page} aria-labelledby="jobs-title">
      <h1 id="jobs-title" className="t-title-1">
        {C.title}
      </h1>
      {problem === 'failed' ? (
        <ErrorPanel
          onRetry={() => {
            setProblem(null);
            setTick((n) => n + 1);
          }}
        />
      ) : problem === 'off' ? (
        <FinishRegistration headingLevel={2}>
          <p className={styles.muted}>{C.off}</p>
        </FinishRegistration>
      ) : rows === null ? (
        <p role="status" className={styles.muted}>
          {C.loading}
        </p>
      ) : (
        <>
          {mine.length === 0 && !cursor ? (
            <FinishRegistration headingLevel={2}>
              <p className={styles.muted}>{C.empty}</p>
            </FinishRegistration>
          ) : null}
          {ORDER.map((g) => {
            const inGroup = mine.filter((s) => jobGroup(s) === g);
            if (inGroup.length === 0) return null;
            return (
              <section key={g} className={styles.tight} aria-labelledby={`jobs-${g}`}>
                <h2 id={`jobs-${g}`} className="t-title-3">
                  {C.groups[g]}
                </h2>
                <ul className={styles.rows}>
                  {inGroup.map((s) => (
                    <li key={s.id} className={styles.row}>
                      <span className={styles.tight}>
                        <Link href={`/pro/quotes/${s.id}`} className={styles.source}>
                          {s.title}
                        </Link>
                        <span className={styles.small}>{jobLine(s)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          {more === 'failed' ? <p role="alert">{C.moreFailed}</p> : null}
          {cursor ? (
            <button
              type="button"
              className={buttonClass('secondary')}
              disabled={more === 'loading'}
              onClick={() => void loadMore()}
            >
              {more === 'loading' ? C.loadingMore : C.more}
            </button>
          ) : null}
        </>
      )}
    </article>
  );
}
