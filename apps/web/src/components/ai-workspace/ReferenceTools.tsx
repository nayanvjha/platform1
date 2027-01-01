'use client';

/*
 * AI-07 (`mvx_ai_references`) on the web: the reading of a reference as one line the member can
 * change, the pictures from a moodboard or an idea on the look step, and "Based on" under a result.
 * A press here sends one request; nothing is read or made by opening a page.
 */

import {
  REFERENCE_COPY as COPY,
  basedOnReferences,
  canEditReferenceWords,
  freeReferenceRole,
  referenceLine,
  type CollectionItemDetail,
  type WorkspaceProject,
  type WorkspaceReference,
} from '@tatva/contracts';
import { createT, ENGLISH_DEVICE } from '@tatva/contracts/copy';
import { AI } from '@tatva/contracts/copy/ai';
import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { fileSrc } from '@/components/wall-studio/paths';
import { buttonClass } from '@/components/ui/button-class';
import type { MemberResult } from '@/lib/member-api';
import { ReferenceSlots, addErrorLine, type ReferenceControl } from './ReferenceSlots';
import { ideaReferenceRights, libraryPicture } from './workspace-client';
import { t, type WsKey } from './workspace-copy';
import styles from './workspace.module.css';

const words = createT(AI, ENGLISH_DEVICE);
const roleName = (r: WorkspaceReference['role']) => t(`ws.refs.role_${r}` as WsKey);

export function ReferenceWords({
  refItem: ref,
  disabled,
  onSave,
}: {
  refItem: WorkspaceReference;
  disabled: boolean;
  onSave: (words: string[]) => Promise<boolean>;
}) {
  const id = useId();
  const [text, setText] = useState<string | null>(null);
  if (!ref.analysis) return null;
  const line = referenceLine(ref.role, ref.analysis);
  if (text !== null)
    return (
      <form
        className={styles.fineRow}
        onSubmit={(e) => {
          e.preventDefault();
          const words = text
            .split(',')
            .map((w) => w.trim().slice(0, 60))
            .filter((w) => w !== '')
            .slice(0, 8);
          if (words.length > 0) void onSave(words).then((ok) => ok && setText(null));
        }}
      >
        <label htmlFor={id} className={styles.help}>
          {COPY.edit}. {COPY.editHelp}
        </label>
        <input
          id={id}
          className={styles.input}
          value={text}
          maxLength={200}
          onChange={(e) => setText(e.target.value)}
        />
        <div className={styles.row}>
          <button type="submit" className={styles.iconButton} disabled={disabled || !text.trim()}>
            {COPY.save}
          </button>
          <button type="button" className={styles.linkButton} onClick={() => setText(null)}>
            {COPY.cancel}
          </button>
        </div>
      </form>
    );
  return (
    <>
      {line ? (
        <p className={styles.meta} data-ref-line="">
          {COPY.taking}: {line}
        </p>
      ) : null}
      {canEditReferenceWords(ref.role) ? (
        <div>
          <button
            type="button"
            className={styles.linkButton}
            disabled={disabled}
            data-ref-action="words"
            onClick={() => setText(line)}
          >
            {COPY.edit}
          </button>
        </div>
      ) : null}
    </>
  );
}

/** A Design Library picture, read once; null until read, or when it is no longer shown. */
function useLibraryPicture(itemId: string | null): CollectionItemDetail | null {
  const [picture, setPicture] = useState<CollectionItemDetail | null>(null);
  useEffect(() => {
    if (!itemId) return;
    let live = true;
    void libraryPicture(itemId).then((r) => {
      if (live && r.ok) setPicture(r.data);
    });
    return () => {
      live = false;
    };
  }, [itemId]);
  return picture?.item.id === itemId ? picture : null;
}

/** On the photo step: the library picture is kept for the Look step; the room's photo comes first. */
export function LibraryFirst({ itemId }: { itemId: string | null }) {
  const picture = useLibraryPicture(itemId);
  if (!picture?.ai_reference) return null;
  return (
    <div role="status" data-library-first="">
      <p>{words('ai.library.from', { title: picture.item.title })}</p>
      <p className={styles.help}>{words('ai.library.photo_first')}</p>
    </div>
  );
}

/** The References block of the look step: the slots, and the pictures of where the member came from. */
export function LookReferences({
  project,
  online,
  ideaId,
  libraryId = null,
  moodboardId,
  withConsent,
  control,
  addBoard,
}: {
  project: WorkspaceProject;
  online: boolean;
  ideaId: string | null;
  libraryId?: string | null;
  moodboardId: string | null;
  withConsent: (run: () => void) => void;
  control: Pick<ReferenceControl, 'add' | 'patch' | 'remove' | 'upload'>;
  addBoard: (documentId: string) => Promise<MemberResult<WorkspaceProject>>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const library = useLibraryPicture(libraryId);
  const pressing = useRef(false);
  useEffect(() => {
    if (!ideaId) return;
    let live = true;
    void ideaReferenceRights(ideaId).then((r) => {
      if (live && r.ok) setAllowed(r.data.allowed);
    });
    return () => {
      live = false;
    };
  }, [ideaId]);
  if (project.references_state === 'off') return null;
  const max = project.limits.max_references;
  const off =
    busy || !online || project.references.length >= max || project.references_state !== 'on';
  const go = (run: () => Promise<MemberResult<WorkspaceProject>>) =>
    withConsent(() => {
      if (pressing.current) return;
      pressing.current = true;
      setBusy(true);
      setError(null);
      void run().then((r) => {
        pressing.current = false;
        setBusy(false);
        if (!r.ok) setError(addErrorLine(r, max));
      });
    });
  const usedIdea = project.references.some((r) => r.source?.id === ideaId);
  const usedLibrary = project.references.some((r) => r.source?.id === libraryId);
  const usedBoard = project.references.some((r) => r.source?.document_id === moodboardId);
  return (
    <section className={styles.panel} aria-label={COPY.title} data-look-references="">
      <h2 className="t-title-3">{COPY.title}</h2>
      {moodboardId && !usedBoard ? (
        <div data-from-moodboard="">
          <p>{COPY.fromMoodboard}</p>
          <p className={styles.help}>{COPY.moodboardHelp}</p>
          <button
            type="button"
            className={buttonClass('secondary')}
            disabled={off}
            onClick={() => go(() => addBoard(moodboardId))}
          >
            {COPY.addMoodboard}
          </button>
        </div>
      ) : null}
      {ideaId && !usedIdea && allowed === false ? <p role="status">{COPY.rights}</p> : null}
      {ideaId && !usedIdea && allowed ? (
        <p>
          <button
            type="button"
            className={buttonClass('secondary')}
            disabled={off}
            data-use-look=""
            onClick={() =>
              go(() =>
                control.add({
                  source: { kind: 'idea', id: ideaId },
                  role: freeReferenceRole(project.references.map((r) => r.role)) ?? 'style',
                }),
              )
            }
          >
            {COPY.useLook}
          </button>
        </p>
      ) : null}
      {library && !usedLibrary ? (
        <div data-from-library="">
          <p>{words('ai.library.from', { title: library.item.title })}</p>
          {library.item.credit ? <p className={styles.help}>{library.item.credit}</p> : null}
          <p className={styles.help}>
            {library.ai_reference ? words('ai.library.help') : words('ai.library.refused')}
          </p>
          {library.ai_reference ? (
            <button
              type="button"
              className={buttonClass('secondary')}
              disabled={off}
              data-use-library=""
              onClick={() =>
                go(() =>
                  control.add({
                    source: { kind: 'collection_item', id: library.item.id },
                    role: freeReferenceRole(project.references.map((r) => r.role)) ?? 'style',
                  }),
                )
              }
            >
              {words('ai.library.add')}
            </button>
          ) : null}
        </div>
      ) : null}
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      <ReferenceSlots
        control={{
          ...control,
          items: project.references,
          state: project.references_state,
          max,
          tools07: true,
        }}
        disabled={!online}
        online={online}
      />
    </section>
  );
}

/** FR-8: up to three small pictures the design was based on; one opens where it came from. */
export function BasedOn({
  project,
  run,
}: {
  project: Pick<WorkspaceProject, 'references'>;
  run: { created_at: string } | null | undefined;
}) {
  const refs = basedOnReferences(project.references, run).slice(0, 3);
  if (refs.length === 0) return null;
  return (
    <section aria-label={COPY.basedOn} data-based-on="">
      <h3 className="t-title-3">{COPY.basedOn}</h3>
      <ul className={styles.refList}>
        {refs.map((r) => {
          const name = roleName(r.role);
          const href =
            r.source?.kind === 'idea'
              ? `/ideas/${encodeURIComponent(r.source.id)}`
              : r.source?.kind === 'collection_item'
                ? `/designs/${encodeURIComponent(r.source.id)}`
                : r.source?.document_id
                  ? `/canvas/${encodeURIComponent(r.source.document_id)}`
                  : null;
          const picture = (
            // A private picture through the API (signed redirect); never next/image.
            // eslint-disable-next-line @next/next/no-img-element
            <img className={styles.refThumb} src={fileSrc(r.file_id, 'thumb')} alt="" />
          );
          return (
            <li key={r.id}>
              {href ? (
                <Link href={href} aria-label={COPY.openSource(name)}>
                  {picture}
                </Link>
              ) : (
                picture
              )}
              <p className={styles.meta}>{name}</p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
