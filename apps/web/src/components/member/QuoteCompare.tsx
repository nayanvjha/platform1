'use client';

import {
  CLIENT_FEATURE,
  COMPARE_JOBS_MAX,
  HEADER,
  HomeProjectJobList,
  JobQuoteCompare,
  QUOTE_WORDS as Q,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { ErrorPanel } from '@tatva/ui-web/states/ErrorPanel';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { dayText } from '@/lib/job-estimate';
import { memberFetch } from '@/lib/member-api';
import { signInFor } from '@/lib/member-shell';
import styles from './quote.module.css';
import spine from './spine.module.css';

/**
 * INT-05 FR-7 (switch `mvx_quote_compare`): two or three quotes of one project in a table by room.
 * The first one chosen is the measure; each other figure says how it differs, in words. Nothing
 * here says which quote to take.
 */
export function QuoteCompare({ projectId, first }: { projectId: string; first: string | null }) {
  const [jobs, setJobs] = useState<HomeProjectJobList['data'] | null | 'failed'>(null);
  const [picked, setPicked] = useState<string[]>(first ? [first] : []);
  const [data, setData] = useState<{
    key: string;
    table: JobQuoteCompare | null;
    notYours: boolean;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const base = `/home-projects/${encodeURIComponent(projectId)}`;
  useEffect(() => {
    let live = true;
    void memberFetch(`${base}/jobs`, HomeProjectJobList).then((r) => {
      if (!live) return;
      if (r.status === 401)
        return window.location.assign(signInFor(`/projects/${projectId}/quotes`));
      setJobs(r.ok ? r.data.data.filter((j) => j.status !== 'cancelled') : 'failed');
    });
    return () => {
      live = false;
    };
  }, [base, projectId, attempt]);
  const chosen = Array.isArray(jobs) ? picked.filter((p) => jobs.some((j) => j.id === p)) : [];
  const key = chosen.length >= 2 ? chosen.join(',') : '';
  useEffect(() => {
    if (!key) return;
    let live = true;
    void memberFetch(`${base}/quotes/compare?job_ids=${key}`, JobQuoteCompare, {
      headers: { [HEADER.clientFeatures]: CLIENT_FEATURE.compareAccepted },
    }).then((r) => {
      if (!live) return;
      const notYours = !r.ok && (r.status === 403 || r.status === 404);
      setData({ key, table: r.ok ? r.data : null, notYours });
    });
    return () => {
      live = false;
    };
  }, [base, key, attempt]);
  const table = data?.key === key ? data : null;
  const retry = () => {
    setJobs((j) => (j === 'failed' ? null : j));
    setData(null);
    setAttempt((n) => n + 1);
  };
  return (
    <article className={spine.page} aria-labelledby="compare-title">
      <div className={spine.head}>
        <h1 id="compare-title" className="t-title-1">
          {Q.compareTitle}
        </h1>
        <Link href={`/projects/${projectId}`} className={buttonClass('secondary')}>
          Back to the project
        </Link>
      </div>
      {jobs === null ? (
        <p role="status" className={spine.muted}>
          Loading
        </p>
      ) : jobs === 'failed' ? (
        <ErrorPanel onRetry={retry} />
      ) : jobs.length < 2 ? (
        <p>{Q.compareNone}</p>
      ) : (
        <fieldset className={styles.options}>
          <legend>{Q.comparePick}</legend>
          {jobs.map((j) => {
            const on = chosen.includes(j.id);
            const full = !on && chosen.length >= COMPARE_JOBS_MAX;
            return (
              <label key={j.id} className={styles.option}>
                <input
                  type="checkbox"
                  checked={on}
                  disabled={full}
                  aria-describedby={full ? 'compare-max' : undefined}
                  onChange={() =>
                    setPicked(on ? chosen.filter((x) => x !== j.id) : [...chosen, j.id])
                  }
                />
                <span>
                  {j.professional_name ?? j.title}
                  {j.professional_name ? <span className={styles.small}> {j.title}</span> : null}
                </span>
              </label>
            );
          })}
        </fieldset>
      )}
      {chosen.length >= COMPARE_JOBS_MAX ? (
        <p id="compare-max" className={spine.muted}>
          {Q.compareMax}
        </p>
      ) : null}
      {!key ? null : !table ? (
        <p role="status" className={spine.muted}>
          Loading
        </p>
      ) : table.table ? (
        <CompareTable data={table.table} projectId={projectId} />
      ) : table.notYours ? (
        <p role="status">{Q.compareNotYours}</p>
      ) : (
        <ErrorPanel onRetry={retry} />
      )}
    </article>
  );
}

export function CompareTable({ data, projectId }: { data: JobQuoteCompare; projectId: string }) {
  const rows: [string, (string | null)[], (string | null)[]?][] = [
    [Q.total, data.jobs.map((j) => j.total.display), data.jobs.map((j) => j.difference)],
    [Q.gst, data.jobs.map((j) => j.tax.display)],
    [Q.discount, data.jobs.map((j) => j.discount.display)],
    [
      'Valid until',
      data.jobs.map((j) =>
        j.accepted
          ? Q.acceptedWith(j.accepted.option)
          : j.expired
            ? Q.expired
            : j.valid_until
              ? dayText(j.valid_until)
              : 'No date given',
      ),
    ],
    [
      Q.optionsExtra,
      data.jobs.map(
        (j) => j.fee_options.map((o) => `${o.title}, ${o.total.display}`).join('; ') || 'None',
      ),
    ],
    ...data.rooms.map((r): [string, (string | null)[], (string | null)[]] => [
      r.room ?? Q.noRoom,
      r.totals.map((t) => t?.display ?? null),
      r.differences,
    ]),
  ];
  return (
    <div className={styles.stack}>
      <div className={styles.scroll} tabIndex={0} role="region" aria-label={Q.compareTitle}>
        <table className={styles.compare} data-testid="quote-compare">
          <thead>
            <tr>
              <td />
              {data.jobs.map((j) => (
                <th key={j.job_id} scope="col">
                  <Link href={`/projects/${projectId}/jobs/${j.job_id}`}>
                    {j.professional_name}
                  </Link>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([name, values, differences], i) => (
              <tr key={`${i}-${name}`}>
                <th scope="row">{name}</th>
                {values.map((v, n) => (
                  <td key={data.jobs[n]!.job_id}>
                    <span>{v ?? Q.noRoomInQuote}</span>
                    {differences?.[n] ? (
                      <span className={styles.small}>{differences[n]}</span>
                    ) : null}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={spine.muted}>{Q.compareFirst}</p>
      <p className={spine.muted}>{Q.record}</p>
    </div>
  );
}
