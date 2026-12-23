'use client';

import {
  DIRECTORY_BUDGET_LABEL,
  DIRECTORY_LANGUAGE_LABEL,
  SHORTLIST_COMPARE_MAX,
  ShortlistCompare,
  ShortlistList,
  type ProBudgetBand,
  type ShortlistCompareColumn,
  type ShortlistEntry,
  type WorkLanguage,
} from '@tatva/contracts';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { priceLine } from '@/lib/directory-filters';
import { enquireHref } from '@/lib/enquiry-look';
import { memberFetch } from '@/lib/member-api';
import { profilePath } from '@/lib/seo';
import studio from '../plan-studio/studio.module.css';
import styles from './sharing.module.css';

const nameOf = (e: { business_name: string | null; display_name: string | null }) =>
  e.business_name ?? e.display_name ?? 'A professional';

function replyText(s: number | null): string {
  if (s === null) return 'Not enough replies yet';
  const h = Math.max(1, Math.round(s / 3600));
  return h < 24 ? `About ${h} ${h === 1 ? 'hour' : 'hours'}` : `About ${Math.round(h / 24)} days`;
}

const words = (items: string[]) => (items.length ? items.join(', ') : 'Not stated');

/** One row of the comparison: a label and the words each column shows. Facts only, no winner. */
export function compareFacts(c: ShortlistCompareColumn): [string, string][] {
  const facts: [string, string][] = [
    ['Trade', c.trade ?? 'Not stated'],
    ['Works in', words(c.areas)],
    ['Budgets', words(c.budget_bands.map((b) => DIRECTORY_BUDGET_LABEL[b as ProBudgetBand] ?? b))],
    ['Languages', words(c.languages.map((l) => DIRECTORY_LANGUAGE_LABEL[l as WorkLanguage] ?? l))],
    ['Experience', c.years_experience === null ? 'Not stated' : `${c.years_experience} years`],
    ['Typical price from', priceLine(c)?.replace(/^From /, '') ?? 'Not stated'],
    ['Typical first reply', replyText(c.first_reply_median_s)],
    ['Checked by Tatva', c.verified_claims.length ? c.verified_claims.join(', ') : 'Nothing yet'],
    ['Portfolio work', String(c.published_projects)],
    ['Jobs done on Tatva', c.completed_jobs > 0 ? String(c.completed_jobs) : 'None yet'],
    ['Your note', c.note ?? 'No note yet'],
  ];
  // No rating row while reviews are off (the server sends no count).
  if (c.review_count !== null)
    facts.splice(6, 0, [
      'Rating',
      c.review_count === 0
        ? 'No reviews yet'
        : c.rating_avg === null
          ? `${c.review_count} ${c.review_count === 1 ? 'review' : 'reviews'}, no rating yet`
          : `${c.rating_avg.toFixed(1)} from ${c.review_count} ${c.review_count === 1 ? 'review' : 'reviews'}`,
    ]);
  return facts.map(([label, value]) => [
    label,
    c.available || label === 'Your note' ? value : 'No longer available',
  ]);
}

/** The rows split into those that differ and those every available column shares (FR-5). */
export function compareRows(cols: ShortlistCompareColumn[]) {
  const per = cols.map(compareFacts);
  const allAvailable = cols.every((c) => c.available);
  const rows = per[0]!.map(([label], i) => ({ label, values: per.map((p) => p[i]![1]) }));
  const isSame = (r: (typeof rows)[number]) =>
    r.label !== 'Your note' && allAvailable && new Set(r.values).size === 1;
  return { differing: rows.filter((r) => !isSame(r)), same: rows.filter(isSame) };
}

function CompareTable({
  cols,
  canEdit,
  consultFor,
  onRemove,
}: {
  cols: ShortlistCompareColumn[];
  /** The project a request starts from; null while consultations are off. */
  consultFor: string | null;
  canEdit: boolean;
  onRemove: (e: { professional_id: string }) => Promise<void>;
}) {
  const { differing, same } = compareRows(cols);
  return (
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
          {differing.map((r) => (
            <tr key={r.label}>
              <th scope="row">{r.label}</th>
              {r.values.map((v, i) => (
                <td key={cols[i]!.professional_id}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">
              <span className="sr-only">Actions</span>
            </th>
            {cols.map((c) => (
              <td key={c.professional_id}>
                {c.available && c.slug ? (
                  <Link
                    className={studio.btn}
                    href={consultFor ? enquireHref(c.slug, null, consultFor) : profilePath(c.slug)}
                    aria-label={`${consultFor ? 'Request a consultation with' : 'Open the profile of'} ${nameOf(c)}`}
                  >
                    {consultFor ? 'Request a consultation' : 'Open profile'}
                  </Link>
                ) : null}
                {canEdit ? (
                  <button
                    type="button"
                    className={studio.btn}
                    aria-label={`Remove ${c.available ? nameOf(c) : 'this entry'} from the comparison and shortlist`}
                    onClick={() => void onRemove(c)}
                  >
                    Remove
                  </button>
                ) : null}
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
      {same.length ? (
        <details>
          <summary>Same for all</summary>
          <dl>
            {same.map((r) => (
              <div key={r.label}>
                <dt>{r.label}</dt>
                <dd>{r.values[0]}</dd>
              </div>
            ))}
          </dl>
        </details>
      ) : null}
    </div>
  );
}

/**
 * HZ-08: the people a homeowner is considering for one home project, behind `mvx_shortlist`. The
 * panel draws nothing while the switch is off (the API answers 404). Up to three can be compared
 * side by side; the table lists facts and never picks a winner. A view-only member sees the list
 * and the comparison but no notes, note button or remove button. With `consultation`
 * (`mvx_consultation`) each entry starts a request with this project behind it (HZ-09).
 */
export function ShortlistPanel({
  projectId,
  consultation = false,
}: {
  projectId: string;
  consultation?: boolean;
}) {
  const [list, setList] = useState<ShortlistList | null>(null);
  const [off, setOff] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removed, setRemoved] = useState<{ id: string; note: string | null } | null>(null);
  const [saved, setSaved] = useState<ShortlistList['entries']>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [cols, setCols] = useState<ShortlistCompareColumn[] | null>(null);
  const [noting, setNoting] = useState<{ id: string; text: string } | null>(null);

  const load = useCallback(async () => {
    const r = await memberFetch(`/home-projects/${projectId}/shortlist`, ShortlistList);
    if (r.ok) setList(r.data);
    // Switched off, or not a list this member can open: draw nothing.
    else if (r.code === 'NOT_FOUND' || r.code === 'PROJECT_NOT_FOUND') setOff(true);
    else setError('We could not load your shortlist. Try again in a moment.');
  }, [projectId]);

  useEffect(() => {
    // Read from the server when this opens; its answer sets the state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const loadSaved = useCallback(async () => {
    const r = await memberFetch('/me/saved-professionals', ShortlistList);
    if (r.ok) setSaved(r.data.entries);
  }, []);
  // Read from the server when this opens; its answer sets the state.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => void loadSaved(), [loadSaved]);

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
  const addSaved = async (id: string) => {
    const r = await memberFetch(`/home-projects/${projectId}/shortlist/${id}`, null, {
      method: 'PUT',
      body: {},
    });
    if (!r.ok) return setError('We could not add that. Try again.');
    await memberFetch(`/me/saved-professionals/${id}`, null, { method: 'DELETE' });
    await Promise.all([load(), loadSaved()]);
  };
  const undo = async () => {
    if (!removed) return;
    const r = await memberFetch(`/home-projects/${projectId}/shortlist/${removed.id}`, null, {
      method: 'PUT',
      body: removed.note ? { note: removed.note } : {},
    });
    if (!r.ok) return setError('We could not put that back. Try again.');
    setRemoved(null);
    await load();
  };
  const remove = async (e: Pick<ShortlistEntry, 'professional_id'>) => {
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
      setRemoved({
        id: e.professional_id,
        note: list?.entries.find((x) => x.professional_id === e.professional_id)?.note ?? null,
      });
      setPicked((p) => p.filter((x) => x !== e.professional_id));
      setCols(null);
      await load();
    }
  };
  const saveNote = async () => {
    if (!noting) return;
    const r = await memberFetch(
      `/home-projects/${projectId}/shortlist/${noting.id}`,
      ShortlistList,
      { method: 'PUT', body: { note: noting.text.trim() || null } },
    );
    if (r.ok) {
      setError(null);
      setList(r.data);
      setNoting(null);
      setCols(null);
    } else setError('We could not save the note. Try again.');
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
      {removed && list.can_edit ? (
        <p role="status">
          Removed.{' '}
          <button type="button" onClick={() => void undo()}>
            Undo
          </button>
        </p>
      ) : null}
      {saved.length && list.can_edit ? (
        <ul aria-label="Saved professionals">
          {saved
            .filter((x) => x.available)
            .map((x) => (
              <li key={x.professional_id}>
                {x.business_name ?? x.display_name}{' '}
                <button type="button" onClick={() => void addSaved(x.professional_id)}>
                  Add to this shortlist
                </button>
              </li>
            ))}
        </ul>
      ) : null}
      <h3 className={studio.h3}>Shortlist</h3>
      {list.entries.length === 0 ? (
        <p className={studio.muted}>
          Nobody yet. Choose Add to shortlist on the professionals page or on a profile in the app.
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
              {consultation && e.available && e.slug ? (
                <Link
                  className={studio.btn}
                  href={enquireHref(e.slug, null, projectId)}
                  aria-label={`Request a consultation with ${nameOf(e)}`}
                >
                  Request a consultation
                </Link>
              ) : null}
              {list.can_edit ? (
                noting?.id === e.professional_id ? (
                  <span>
                    <input
                      className={studio.input}
                      aria-label="Your note"
                      maxLength={200}
                      value={noting.text}
                      onChange={(ev) => setNoting({ id: e.professional_id, text: ev.target.value })}
                    />
                    <button type="button" className={studio.btn} onClick={() => void saveNote()}>
                      Save note
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    className={studio.btn}
                    onClick={() => setNoting({ id: e.professional_id, text: e.note ?? '' })}
                  >
                    {e.note ? 'Edit note' : 'Add a note'}
                  </button>
                )
              ) : null}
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
        <CompareTable
          cols={cols}
          canEdit={list.can_edit}
          consultFor={consultation ? projectId : null}
          onRemove={remove}
        />
      ) : null}
    </section>
  );
}
