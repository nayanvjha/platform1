'use client';

import {
  SHORTLIST_NOTE_MAX,
  type ShortlistCompareColumn,
  type ShortlistEntry,
  type ShortlistList,
} from '@tatva/contracts';
import { useCallback, useEffect, useState } from 'react';
import styles from '../plan-studio/studio.module.css';
import { shortlistApi } from './shortlist-client';
import { canCompare, compareRows, MAX_TICKED, SHORTLIST_COPY } from './shortlist-model';

/**
 * HZ-08 (SCR-54, web): a project's shortlist and a facts-only compare table. Table semantics: row
 * labels are row headers, professionals are column headers, so a screen reader reads the label
 * before each value. Rows where everyone matches fold under "Same for all". No score, no winner.
 * Behind `mvx_shortlist`. TODO(UX-03): replace the plain states with the shared states kit.
 */
export function ShortlistPage({ projectId }: { projectId: string }) {
  const [state, setState] = useState<'loading' | 'failed' | 'off' | ShortlistList>('loading');
  const [ticked, setTicked] = useState<string[]>([]);
  const [columns, setColumns] = useState<ShortlistCompareColumn[] | 'loading' | 'failed' | null>(
    null,
  );
  const load = useCallback(async () => {
    const r = await shortlistApi.list(projectId);
    if (r.ok) setState(r.data);
    else setState(r.status === 404 || r.status === 403 ? 'off' : 'failed');
  }, [projectId]);
  useEffect(() => {
    // load() changes state only after its first await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (state === 'loading')
    return (
      <main className={styles.accountPage}>
        <p className={styles.muted}>Loading</p>
      </main>
    );
  if (state === 'off' || state === 'failed')
    return (
      <main className={styles.accountPage}>
        <h1 className={styles.display}>{SHORTLIST_COPY.title}</h1>
        {state === 'off' ? (
          <p data-testid="shortlist-unavailable">{SHORTLIST_COPY.notAvailable}</p>
        ) : (
          <div role="alert">
            <p className={styles.error}>{SHORTLIST_COPY.loadFailed}</p>
            <button
              type="button"
              className={styles.btn}
              onClick={() => {
                setState('loading');
                void load();
              }}
            >
              Try again
            </button>
          </div>
        )}
      </main>
    );

  const toggle = (id: string) =>
    setTicked((t) =>
      t.includes(id) ? t.filter((x) => x !== id) : t.length >= MAX_TICKED ? t : [...t, id],
    );

  async function openCompare() {
    setColumns('loading');
    const r = await shortlistApi.compare(projectId, ticked);
    setColumns(r.ok ? r.data.columns : 'failed');
  }

  if (columns !== null) {
    return (
      <main className={styles.accountPage} data-testid="shortlist-compare">
        <button type="button" className={styles.btnGhost} onClick={() => setColumns(null)}>
          {SHORTLIST_COPY.back}
        </button>
        <h1 className={styles.display}>{SHORTLIST_COPY.title}</h1>
        {columns === 'loading' ? <p className={styles.muted}>Loading</p> : null}
        {columns === 'failed' ? (
          <p role="alert" className={styles.error}>
            {SHORTLIST_COPY.compareFailed}
          </p>
        ) : null}
        {Array.isArray(columns) ? <CompareTable columns={columns} /> : null}
        <p className={styles.caption}>{SHORTLIST_COPY.noWinner}</p>
      </main>
    );
  }

  return (
    <main className={styles.accountPage} data-testid="shortlist">
      <h1 className={styles.display}>{SHORTLIST_COPY.title}</h1>
      <p className={styles.muted}>{SHORTLIST_COPY.intro}</p>
      {!state.can_edit ? <p className={styles.muted}>{SHORTLIST_COPY.viewOnly}</p> : null}
      {state.entries.length === 0 ? (
        <p data-testid="shortlist-empty">{SHORTLIST_COPY.empty}</p>
      ) : (
        <ul className={styles.list} aria-label="Shortlisted professionals">
          {state.entries.map((e) => (
            <EntryRow
              key={e.professional_id}
              entry={e}
              canEdit={state.can_edit}
              ticked={ticked.includes(e.professional_id)}
              tickDisabled={
                !e.available || (!ticked.includes(e.professional_id) && ticked.length >= MAX_TICKED)
              }
              onTick={() => toggle(e.professional_id)}
              onSaveNote={async (note) => {
                const r = await shortlistApi.put(projectId, e.professional_id, note);
                if (r.ok) setState(r.data);
                return r.ok;
              }}
              onRemove={async () => {
                const r = await shortlistApi.remove(projectId, e.professional_id);
                if (r.ok) {
                  setTicked((t) => t.filter((x) => x !== e.professional_id));
                  await load();
                }
              }}
            />
          ))}
        </ul>
      )}
      {state.entries.length > 0 ? (
        <div>
          <button
            type="button"
            className={styles.btnPrimary}
            disabled={!canCompare(ticked.length)}
            onClick={() => void openCompare()}
            data-testid="shortlist-compare-button"
          >
            {canCompare(ticked.length)
              ? SHORTLIST_COPY.compare(ticked.length)
              : SHORTLIST_COPY.pickToCompare}
          </button>
        </div>
      ) : null}
    </main>
  );
}

function EntryRow({
  entry,
  canEdit,
  ticked,
  tickDisabled,
  onTick,
  onSaveNote,
  onRemove,
}: {
  entry: ShortlistEntry;
  canEdit: boolean;
  ticked: boolean;
  tickDisabled: boolean;
  onTick: () => void;
  onSaveNote: (note: string | null) => Promise<boolean>;
  onRemove: () => Promise<void>;
}) {
  const [note, setNote] = useState(entry.note ?? '');
  const [saved, setSaved] = useState(false);
  const name = entry.display_name ?? entry.business_name ?? 'A professional';
  const changed = note.trim() !== (entry.note ?? '');
  return (
    <li data-testid={`shortlist-entry-${entry.professional_id}`}>
      <label className={styles.row}>
        <input
          type="checkbox"
          checked={ticked}
          disabled={tickDisabled}
          onChange={onTick}
          aria-label={`Compare ${name}`}
        />
        <strong>
          {entry.available && entry.slug ? (
            <a href={`/professionals/${entry.slug}`}>{name}</a>
          ) : (
            name
          )}
        </strong>
        <span className={styles.muted}>
          {entry.available ? (entry.trade ?? '') : SHORTLIST_COPY.unavailable}
        </span>
      </label>
      <label className={styles.field}>
        <span>{SHORTLIST_COPY.note}</span>
        <textarea
          className={styles.textarea}
          value={note}
          maxLength={SHORTLIST_NOTE_MAX}
          readOnly={!canEdit}
          onChange={(e) => {
            setNote(e.target.value);
            setSaved(false);
          }}
        />
        <span className={styles.caption}>{SHORTLIST_COPY.noteHint}</span>
      </label>
      {canEdit ? (
        <div className={styles.row}>
          <button
            type="button"
            className={styles.btn}
            disabled={!changed}
            onClick={() => {
              void onSaveNote(note.trim() === '' ? null : note.trim()).then(setSaved);
            }}
          >
            {SHORTLIST_COPY.saveNote}
          </button>
          <button type="button" className={styles.btnGhost} onClick={() => void onRemove()}>
            {SHORTLIST_COPY.remove}
          </button>
          {saved ? <span role="status">Saved</span> : null}
        </div>
      ) : null}
    </li>
  );
}

function CompareTable({ columns }: { columns: ShortlistCompareColumn[] }) {
  const rows = compareRows(columns);
  const differing = rows.filter((r) => !r.same);
  const same = rows.filter((r) => r.same);
  const name = (c: ShortlistCompareColumn) => c.display_name ?? c.business_name ?? 'A professional';
  return (
    <>
      <div style={{ overflowX: 'auto' }}>
        <table data-testid="compare-table">
          <caption className="visually-hidden">Professionals side by side, facts only</caption>
          <thead>
            <tr>
              <td />
              {columns.map((c) => (
                <th key={c.professional_id} scope="col">
                  {c.available && c.slug ? (
                    <a href={`/professionals/${c.slug}`}>{name(c)}</a>
                  ) : (
                    name(c)
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {differing.map((r) => (
              <tr key={r.key}>
                <th scope="row">{r.label}</th>
                {r.values.map((v, i) => (
                  <td key={columns[i]!.professional_id}>{v}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {same.length > 0 ? (
        <details data-testid="compare-same">
          <summary>{SHORTLIST_COPY.same}</summary>
          <ul>
            {same.map((r) => (
              <li key={r.key}>
                <strong>{r.label}:</strong> {r.values[0]}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}
