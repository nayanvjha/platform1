'use client';

import {
  AI_SELECTION_COPY as C,
  AiSelectionTarget,
  AiSelectionWrite,
  CLIENT_FEATURE,
  HEADER,
  WHOLE_HOME,
  type AiSelection,
  type AiSelectionCreateInput,
  type AiSelectionPatchInput,
  type AiSelectionRoom,
} from '@tatva/contracts';
import { Icon } from '@tatva/icons/web';
import { buttonClass } from '@tatva/ui-web';
import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { Dialog } from '@/components/ui/Dialog';
import { memberFetch, type MemberResult } from '@/lib/member-api';
import styles from './spine.module.css';

const enc = encodeURIComponent;
const base = (projectId: string) => `/home-projects/${enc(projectId)}/ai-selections`;
/** AI-12 FR-3: the project page shows how a picture was made (`facts`). */
export const READS_FACTS = {
  headers: {
    [HEADER.clientFeatures]: `${CLIENT_FEATURE.selectionFacts},${CLIENT_FEATURE.selectionSource}`,
  },
};
/** INT-02: the writes behind the button and the project page's section. */
export const selectionsClient = {
  target: (versionId: string) =>
    memberFetch(
      `/me/ai-selections/target?redesign_version_id=${enc(versionId)}`,
      AiSelectionTarget,
      READS_FACTS,
    ),
  choose: (projectId: string, body: AiSelectionCreateInput) =>
    memberFetch(base(projectId), AiSelectionWrite, { method: 'POST', body, ...READS_FACTS }),
  change: (projectId: string, id: string, body: AiSelectionPatchInput) =>
    memberFetch(`${base(projectId)}/${enc(id)}`, AiSelectionWrite, {
      method: 'PATCH',
      body,
      ...READS_FACTS,
    }),
  remove: (projectId: string, id: string) =>
    memberFetch(`${base(projectId)}/${enc(id)}`, null, { method: 'DELETE' }),
  undo: (projectId: string, id: string) =>
    memberFetch(`${base(projectId)}/${enc(id)}/undo`, AiSelectionWrite, {
      method: 'POST',
      body: {},
      ...READS_FACTS,
    }),
};

const HOME = 'home';

/** The room as a plain list box: the project's rooms, "Whole home" last. */
export function RoomSelect({
  rooms,
  value,
  disabled,
  onPick,
}: {
  rooms: readonly AiSelectionRoom[];
  value: Pick<AiSelection, 'room_key' | 'room_name'>;
  disabled: boolean;
  onPick: (key: string | null) => void;
}) {
  const id = useId();
  const now = value.room_key ?? HOME;
  // A room the plan no longer has stays named until another is chosen.
  const gone = value.room_key !== null && !rooms.some((r) => r.key === value.room_key);
  return (
    <span className={styles.actions}>
      <label htmlFor={id}>{C.changeRoom}</label>
      <select
        id={id}
        className={styles.chip}
        value={now}
        disabled={disabled}
        onChange={(e) => onPick(e.target.value === HOME ? null : e.target.value)}
      >
        {gone ? <option value={now}>{value.room_name}</option> : null}
        {rooms.map((r) => (
          <option key={r.key} value={r.key}>
            {r.name}
          </option>
        ))}
        <option value={HOME}>{WHOLE_HOME}</option>
      </select>
    </span>
  );
}

/**
 * One write at a time. A room that already has a chosen picture asks first; the answer is sent
 * again with `replace`. Shared by the button on a picture and the project page.
 */
export function useSelectionWrite(onDone: (w: AiSelectionWrite) => void) {
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [ask, setAsk] = useState<{ room: string; yes: () => void } | null>(null);
  const write = async (
    send: (replace: boolean) => Promise<MemberResult<AiSelectionWrite>>,
    replace = false,
  ) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setNote(null);
    const r = await send(replace);
    inFlight.current = false;
    setBusy(false);
    if (r.ok) {
      setAsk(null);
      onDone(r.data);
    } else if (r.code === 'AI_SELECTION_ROOM_TAKEN' && !replace) {
      const room = r.details.room_name;
      setAsk({
        room: typeof room === 'string' ? room : WHOLE_HOME,
        yes: () => void write(send, true),
      });
    } else {
      setAsk(null);
      setNote(r.code === 'AI_OUTPUT_UNDER_REVIEW' ? C.checking : C.failed);
    }
  };
  const dialog = (
    <Dialog
      open={ask !== null}
      title={C.replaceTitle(ask?.room ?? '')}
      body={C.replaceBody}
      confirmLabel={C.replaceConfirm}
      submitting={busy}
      onConfirm={() => ask?.yes()}
      onClose={() => setAsk(null)}
    />
  );
  return { write, busy, note, setNote, dialog };
}

/**
 * INT-02 FR-1 on the web: "Use in my project" on a Tatva AI picture, the same rules as the phone.
 * Give it a `key` per picture.
 */
export function UseInProject({
  versionId,
  disabledReason,
  asConcept = false,
}: {
  versionId: string;
  /** Why nothing can be pressed now: offline, or the picture is still being checked. */
  disabledReason: string | null;
  /** AI-12 "Save to project": kept beside the room's chosen picture, never in its place. */
  asConcept?: boolean;
}) {
  const [target, setTarget] = useState<AiSelectionTarget | null>(null);
  const [mine, setMine] = useState<{ projectId: string; name: string; at: AiSelection } | null>(
    null,
  );
  const [rooms, setRooms] = useState<readonly AiSelectionRoom[]>([]);
  const [picking, setPicking] = useState(false);
  const [none, setNone] = useState(false);
  const [asking, setAsking] = useState(false);
  const w = useSelectionWrite((r) => {
    const at = r.list.selections.find((x) => x.id === r.selection_id);
    if (!at) return;
    setMine({ projectId: r.list.project_id, name: r.list.project_name, at });
    setRooms(r.list.rooms);
  });

  const take = (t: AiSelectionTarget) => {
    setTarget(t);
    setRooms(t.rooms);
    if (t.project && t.selection)
      setMine({ projectId: t.project.id, name: t.project.name, at: t.selection });
  };
  useEffect(() => {
    let live = true;
    void selectionsClient.target(versionId).then((r) => {
      if (live && r.ok) take(r.data);
    });
    return () => {
      live = false;
    };
  }, [versionId]);

  const chooseIn = (projectId: string) => {
    setPicking(false);
    void w.write((replace) =>
      selectionsClient.choose(projectId, {
        redesign_version_id: versionId,
        replace,
        ...(asConcept ? { role: 'concept' as const } : {}),
      }),
    );
  };
  const press = async () => {
    if (asking || w.busy) return;
    let t = target;
    // After "no project" the member may have made one in another tab, so ask again.
    if (!t || t.projects.length === 0) {
      setAsking(true);
      const r = await selectionsClient.target(versionId);
      setAsking(false);
      if (!r.ok) return w.setNote(C.failed);
      t = r.data;
      take(t);
      if (t.selection) return;
    }
    setNone(t.projects.length === 0);
    if (t.project) chooseIn(t.project.id);
    else if (t.projects.length > 0) setPicking(true);
  };

  const off = disabledReason !== null || w.busy || asking;
  return (
    <div className={styles.useIn} data-use-in-project={mine ? 'done' : 'open'}>
      {mine ? (
        <>
          <span role="status" className={styles.actions}>
            <Icon name="check" size={20} />
            <strong>{C.inProject(mine.name)}</strong>
          </span>
          <RoomSelect
            rooms={rooms}
            value={mine.at}
            disabled={off}
            onPick={(key) =>
              void w.write((replace) =>
                selectionsClient.change(mine.projectId, mine.at.id, { room_key: key, replace }),
              )
            }
          />
        </>
      ) : (
        <button
          type="button"
          className={buttonClass('secondary', 'md')}
          disabled={off}
          onClick={() => void press()}
        >
          {asConcept ? C.save : C.use}
        </button>
      )}
      {picking && target ? (
        <div role="group" aria-label={C.use} className={styles.actions}>
          {target.projects.map((p) => (
            <button
              key={p.id}
              type="button"
              className={styles.chip}
              disabled={off}
              onClick={() => chooseIn(p.id)}
            >
              {p.name}
            </button>
          ))}
        </div>
      ) : null}
      {none ? (
        <p role="status">
          {C.noProject} <Link href="/projects">Projects</Link>
        </p>
      ) : null}
      {(disabledReason ?? w.note) ? (
        <p role="status" className={styles.muted}>
          {disabledReason ?? w.note}
        </p>
      ) : null}
      {w.dialog}
    </div>
  );
}
