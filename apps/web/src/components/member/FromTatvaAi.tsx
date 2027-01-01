'use client';

import {
  AI_CONCEPT_LABEL,
  AI_SELECTION_COPY as C,
  AI_SELECTION_NOTE_MAX,
  AiSelectionList,
  aiConceptLabelLine,
  aiSelectionName,
  type AiSelection,
  type AiSelectionFacts,
  type AiSelectionSource,
} from '@tatva/contracts';
import { Icon } from '@tatva/icons/web';
import { buttonClass, ImageFrame } from '@tatva/ui-web';
import { HonestyLabel } from '@tatva/ui-web/states/HonestyLabel';
import Link from 'next/link';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { designerProjectPath, ideaRunPath, workspacePath } from '@/components/ai-workspace/paths';
import { memberFetch } from '@/lib/member-api';
import { memberImageSrc } from '@/lib/project-spine';
import { READS_FACTS, RoomSelect, selectionsClient, useSelectionWrite } from './UseInProject';
import styles from './spine.module.css';

/** FR-4: Undo stays this long on the page. The server keeps it for 30 days. */
export const UNDO_MS = 8_000;

/**
 * FR-4: where the picture was made. Only its maker is given this. A redesign made outside the
 * workspace opens in the app only, so the web page has no link for it.
 */
const sourcePath = (s: AiSelectionSource | undefined): string | null =>
  s?.kind === 'design' ? workspacePath(s.id) : s?.kind === 'idea' ? ideaRunPath(s.id) : null;

/**
 * INT-02 FR-5 on the web: "From Tatva AI" on the project page. It reads its own list; someone who may
 * not see it (a professional on the project) gets nothing. Drawn only while
 * `mvx_ai_project_records` is on (the page passes that).
 */
export function FromTatvaAi({
  projectId,
  toDesigner,
  guided = false,
}: {
  projectId: string;
  toDesigner: boolean;
  /** AI-01 FR-1: the guided flow is on, so the design is filed in this project from the start. */
  guided?: boolean;
}) {
  const [list, setList] = useState<AiSelectionList | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed' | 'hidden'>('loading');
  const [removed, setRemoved] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const heading = useRef<HTMLHeadingElement>(null);
  const w = useSelectionWrite((r) => setList(r.list));

  const read = useCallback(
    () => memberFetch(`/home-projects/${projectId}/ai-selections`, AiSelectionList, READS_FACTS),
    [projectId],
  );
  const show = useCallback((r: Awaited<ReturnType<typeof read>>) => {
    if (r.ok) {
      setList(r.data);
      setState('ready');
    } else setState(r.status === 404 || r.status === 403 ? 'hidden' : 'failed');
  }, []);
  useEffect(() => {
    let live = true;
    void read().then((r) => {
      if (live) show(r);
    });
    return () => {
      live = false;
      clearTimeout(timer.current);
    };
  }, [read, show]);

  if (state === 'hidden') return null;

  const remove = async (s: AiSelection) => {
    w.setNote(null);
    const r = await selectionsClient.remove(projectId, s.id);
    if (!r.ok) return w.setNote(C.failed);
    setList((l) => (l ? { ...l, selections: l.selections.filter((x) => x.id !== s.id) } : l));
    setRemoved(s.id);
    // The pressed button is gone with its card.
    heading.current?.focus();
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setRemoved(null), UNDO_MS);
  };

  return (
    <section
      className={styles.section}
      aria-labelledby="tatva-ai-title"
      data-testid="from-tatva-ai"
    >
      <h2 id="tatva-ai-title" ref={heading} tabIndex={-1} className="t-title-2">
        {C.sectionTitle}
      </h2>
      {state === 'loading' ? (
        <p role="status" className={styles.muted}>
          Loading what you chose
        </p>
      ) : null}
      {state === 'failed' ? (
        <div role="alert" className={styles.actions}>
          <p>{C.loadFailed}</p>
          <button
            type="button"
            className={buttonClass('secondary', 'md')}
            onClick={() => {
              setState('loading');
              void read().then(show);
            }}
          >
            {C.retry}
          </button>
        </div>
      ) : null}
      {removed ? (
        <p role="status" className={styles.actions}>
          {C.removed}
          <button
            type="button"
            className={styles.quiet}
            onClick={() => {
              clearTimeout(timer.current);
              const id = removed;
              setRemoved(null);
              void w.write(() => selectionsClient.undo(projectId, id));
            }}
          >
            {C.undo}
          </button>
        </p>
      ) : null}
      {w.note ? (
        <p role="alert" className={styles.muted}>
          {w.note}
        </p>
      ) : null}
      {list && list.selections.length === 0 ? (
        <>
          <p className={styles.muted}>{C.empty}</p>
          {list.can_edit && toDesigner ? (
            <Link
              href={guided ? designerProjectPath(projectId) : '/studio/ai'}
              className={buttonClass('secondary', 'md')}
            >
              {C.emptyAction}
            </Link>
          ) : null}
        </>
      ) : null}
      {list && list.selections.length > 0 ? (
        <ul className={`${styles.grid} ${styles.beside}`}>
          {list.selections.map((s) => (
            <li key={s.id} className={styles.card} data-selection={s.role}>
              {s.available && s.file_id ? (
                <ImageFrame
                  src={memberImageSrc({ project_id: projectId, id: s.asset_id }, 'thumb')}
                  alt={aiSelectionName(s, AI_CONCEPT_LABEL)}
                  ratio="landscape"
                  missingIcon={<Icon name="ai" size={24} />}
                />
              ) : (
                <span className={styles.tile}>{s.role === 'product' ? s.title : C.gone}</span>
              )}
              <strong>{s.room_name}</strong>
              <span className={styles.muted}>
                {[
                  s.role === 'selected'
                    ? list.can_edit
                      ? C.chosen
                      : C.chosenViewer
                    : s.role === 'product'
                      ? C.product
                      : C.concept,
                  s.version_number ? `v${s.version_number}` : null,
                ]
                  .filter(Boolean)
                  .join(', ')}
              </span>
              {/* AI-12 FR-2: the mark, "Not to scale" and the picture's date, without opening anything. */}
              {s.label_key ? (
                <HonestyLabel
                  kind="ai_concept"
                  line={aiConceptLabelLine(s.facts?.made_at ?? null)}
                />
              ) : null}
              {s.note ? <p>{s.note}</p> : null}
              {s.facts ? <Facts projectId={projectId} selection={s} facts={s.facts} /> : null}
              {sourcePath(s.source) ? (
                <Link href={sourcePath(s.source)!} className={styles.quiet}>
                  {C.openSource}
                  <span className="visually-hidden"> {aiSelectionName(s, AI_CONCEPT_LABEL)}</span>
                </Link>
              ) : null}
              {list.can_edit ? (
                <Edit
                  key={`${s.id}:${s.note ?? ''}`}
                  selection={s}
                  busy={w.busy}
                  rooms={list.rooms}
                  onChange={(body) =>
                    void w.write((replace) =>
                      selectionsClient.change(projectId, s.id, { ...body, replace }),
                    )
                  }
                  onRemove={() => void remove(s)}
                />
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {w.dialog}
    </section>
  );
}

/** AI-12 FR-3: how the picture was made, closed until asked for. Never a size, a cost or a scale. */
function Facts({
  projectId,
  selection: s,
  facts: f,
}: {
  projectId: string;
  selection: AiSelection;
  facts: AiSelectionFacts;
}) {
  return (
    <details className={styles.useIn} data-testid={`selection-facts-${s.id}`}>
      <summary className={styles.quiet}>
        {C.details}
        <span className="visually-hidden"> {aiSelectionName(s, AI_CONCEPT_LABEL)}</span>
      </summary>
      {f.source_file_id ? (
        <ImageFrame
          src={memberImageSrc({ project_id: projectId, id: s.asset_id }, 'thumb', 'source')}
          alt={C.before}
          ratio="landscape"
          missingIcon={<Icon name="ai" size={24} />}
        />
      ) : null}
      {f.source_file_id ? <span className={styles.muted}>{C.before}</span> : null}
      {f.style ? (
        <p>
          {C.style}: {f.style}
        </p>
      ) : null}
      <FactList title={C.settings} lines={f.settings} />
      <FactList title={C.changed} lines={f.changed} />
    </details>
  );
}

function FactList({ title, lines }: { title: string; lines: readonly string[] }) {
  const id = useId();
  if (lines.length === 0) return null;
  return (
    <>
      <strong id={id}>{title}</strong>
      <ul className={styles.facts} aria-labelledby={id}>
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </>
  );
}

function Edit({
  selection: s,
  rooms,
  busy,
  onChange,
  onRemove,
}: {
  selection: AiSelection;
  rooms: AiSelectionList['rooms'];
  busy: boolean;
  onChange: (body: { room_key?: string | null; role?: 'selected'; note?: string | null }) => void;
  onRemove: () => void;
}) {
  const id = useId();
  const [note, setNote] = useState(s.note ?? '');
  return (
    <details className={styles.useIn}>
      <summary className={styles.quiet}>
        Change<span className="visually-hidden"> {aiSelectionName(s, AI_CONCEPT_LABEL)}</span>
      </summary>
      {s.role === 'concept' ? (
        <button
          type="button"
          className={buttonClass('secondary', 'md')}
          disabled={busy || !s.available}
          onClick={() => onChange({ role: 'selected' })}
        >
          {C.choose}
        </button>
      ) : null}
      <RoomSelect
        rooms={rooms}
        value={s}
        disabled={busy}
        onPick={(room_key) => onChange({ room_key })}
      />
      <label htmlFor={id}>{C.note}</label>
      <textarea
        id={id}
        className={styles.note}
        rows={3}
        maxLength={AI_SELECTION_NOTE_MAX}
        placeholder={C.notePlaceholder}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <span className={styles.actions}>
        <button
          type="button"
          className={buttonClass('secondary', 'md')}
          disabled={busy || note.trim() === (s.note ?? '')}
          onClick={() => onChange({ note: note.trim() || null })}
        >
          {C.noteSave}
        </button>
        <button type="button" className={styles.quiet} disabled={busy} onClick={onRemove}>
          {C.remove}
        </button>
      </span>
    </details>
  );
}
