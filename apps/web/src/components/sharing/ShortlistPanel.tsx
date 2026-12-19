'use client';

import {
  SHORTLIST_COMPARE_MAX,
  ShortlistCompare,
  ShortlistList,
  type ShortlistCompareColumn,
  type ShortlistEntry,
} from '@tatva/contracts';
import { useCallback, useEffect, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import studio from '../plan-studio/studio.module.css';
import styles from './sharing.module.css';

const BAND: Record<string, string> = {
  under_5l: 'Up to 5 lakh rupees',
  '5_to_15l': '5 to 15 lakh rupees',
  '15_to_40l': '15 to 40 lakh rupees',
  '40l_plus': 'Above 40 lakh rupees',
};

const nameOf = (e: { business_name: string | null; display_name: string | null }) =>
  e.business_name ?? e.display_name ?? 'A professional';

function replyText(s: number | null): string {
  if (s === null) return 'Not enough replies yet';
  const h = Math.max(1, Math.round(s / 3600));
  return h < 24 ? `About ${h} ${h === 1 ? 'hour' : 'hours'}` : `About ${Math.round(h / 24)} days`;
}

/** One row of the comparison: a label and the words each column shows. Facts only, no winner. */
export function compareFacts(c: ShortlistCompareColumn): [string, string][] {
  return [
    ['Trade', c.trade ?? 'Not stated'],
    ['Works in', c.areas.length ? c.areas.join(', ') : 'Not stated'],
    [
      'Budgets',
      c.budget_bands.length ? c.budget_bands.map((b) => BAND[b] ?? b).join(', ') : 'Not stated',
    ],
    ['Languages', c.languages.length ? c.languages.join(', ').toUpperCase() : 'Not stated'],
    ['Experience', c.years_experience === null ? 'Not stated' : `${c.years_experience} years`],
    ['Typical first reply', replyText(c.first_reply_median_s)],
    ['Checked by Tatva', c.verified_claims.length ? c.verified_claims.join(', ') : 'Nothing yet'],
    ['Projects shown', String(c.published_projects)],
    ['Your note', c.note ?? 'None'],
  ];
}

/**
 * HZ-08: the people a homeowner is considering for one home project, behind `mvx_shortlist`. The
 * panel draws nothing while the switch is off (the API answers 404). Up to three can be compared
 * side by side; the table lists facts and never picks a winner. A view-only member sees the list
 * and the comparison but no remove button.
 */
export function ShortlistPanel({ projectId }: { projectId: string }) {
  const [list, setList] = useState<ShortlistList | null>(null);
  const [off, setOff] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [cols, setCols] = useState<ShortlistCompareColumn[] | null>(null);

  const load = useCallback(async () => {
    const r = await memberFetch(`/home-projects/${projectId}/shortlist`, ShortlistList);
    if (r.ok) setList(r.data);
    else if (r.code === 'NOT_FOUND') setOff(true);
    else setError('We could not load your shortlist. Try again in a moment.');
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (off) return null;
  if (!list)
    return (
      <p className={studio.muted} role={error ? 'alert' : 'status'}>
        {error ?? 'Loading your shortlist...'}
      </p>
    );

  const toggle = (id: string) => {
    setCols(null);
    setPicked((p) =>
      p.includes(id)
        ? p.filter((x) => x !== id)
        : p.length < SHORTLIST_COMPARE_MAX
          ? [...p, id]
          : p,
    );
  };
  const remove = async (e: ShortlistEntry) => {
    const r = await memberFetch(
      `/home-projects/${projectId}/shortlist/${e.professional_id}`,
      null,
      {
        method: 'DELETE',
      },
    );
    if (!r.ok) setError('We could not remove that. Try again.');
    else {
      setError(null);
      setPicked((p) => p.filter((x) => x !== e.professional_id));
      setCols(null);
      await load();
    }
  };
  const compare = async () => {
    const r = await memberFetch(
      `/home-projects/${projectId}/shortlist/compare?ids=${picked.join(',')}`,
      ShortlistCompare,
    );
    if (r.ok) {
      setError(null);
      setCols(r.data.columns);
    } else setError('We could not compare them. Try again.');
  };

  return (
    <section className={styles.panel} aria-label="Shortlist" data-testid="project-shortlist">
      <h3 className={studio.h3}>Shortlist</h3>
      {list.entries.length === 0 ? (
        <p className={studio.muted}>
          Nobody yet. Open a professional&apos;s profile in the app and choose Add to shortlist.
        </p>
      ) : (
        <ul className={styles.people}>
          {list.entries.map((e) => (
            <li key={e.professional_id} className={styles.person}>
              <span>
                <input
                  type="checkbox"
                  aria-label={`Compare ${e.available ? nameOf(e) : 'this entry'}`}
                  checked={picked.includes(e.professional_id)}
                  disabled={!e.available}
                  onChange={() => toggle(e.professional_id)}
                />{' '}
                <strong>{e.available ? nameOf(e) : 'No longer available'}</strong>
                {e.available && e.trade ? <span className={studio.muted}> {e.trade}</span> : null}
                {e.note ? <span className={studio.muted}>. {e.note}</span> : null}
              </span>
              {list.can_edit ? (
                <button
                  type="button"
                  className={studio.btn}
                  onClick={() => void remove(e)}
                  aria-label={`Remove ${e.available ? nameOf(e) : 'this entry'} from the shortlist`}
                >
                  Remove
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {error ? (
        <p className={studio.error} role="alert">
          {error}
        </p>
      ) : null}
      {list.entries.length >= 2 ? (
        <>
          <button
            type="button"
            className={studio.btn}
            disabled={picked.length < 2}
            onClick={() => void compare()}
          >
            Compare {picked.length >= 2 ? picked.length : ''} selected
          </button>
          <p className={studio.caption}>
            Choose 2 or 3 to compare. Tatva does not pick a best one.
          </p>
        </>
      ) : null}
      {cols ? (
        <div role="region" aria-label="Comparison" tabIndex={0} style={{ overflowX: 'auto' }}>
          <table data-testid="shortlist-compare">
            <thead>
              <tr>
                <th scope="col">
                  <span className="sr-only">Fact</span>
                </th>
                {cols.map((c) => (
                  <th key={c.professional_id} scope="col">
                    {c.available ? nameOf(c) : 'No longer available'}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {compareFacts(cols[0]!).map(([label], i) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  {cols.map((c) => (
                    <td key={c.professional_id}>{compareFacts(c)[i]![1]}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
