'use client';

/*
 * AI-05 (`mvx_ai_object_edit`) on the web: change one object in a finished picture. Tap it, pick it
 * from the list, type its name or mark it; say Remove, Replace, Change material or Change colour;
 * see the result beside the picture it came from; then Apply or Discard. The words, the lock rule and
 * the body of the press come from contracts, the same on both.
 *
 * What spends: only Preview, with the cost written under it. Finding objects, choosing, Apply,
 * Discard, Undo and Redo spend nothing. A double tap is one press (the ref is set before any
 * await), and a press whose answer was lost is sent again with the same key, so the server answers
 * with the edit it already has.
 *
 * A preview is a version that is not current: Apply makes it current and the next edit starts from
 * it, Discard goes back. Undo and Redo move between the pictures of this visit; none is deleted.
 */

import {
  OBJECT_EDIT_COPY as C,
  OBJECT_VERBS,
  OBJECT_WORDS_MAX,
  answerLost,
  findObject,
  objectEditBody,
  objectEditDone,
  objectEditMissing,
  objectEditRefusal,
  objectName,
  sameObjectEdit,
  type EditRegionRequest,
  type ObjectEditDraft,
  type ObjectVerb,
  type RedesignVersion,
  type RedesignVersionList,
  type WorkspaceProject,
} from '@tatva/contracts';
import { HonestyLabel } from '@tatva/ui-web/states/HonestyLabel';
import { useReducer, useRef, useState } from 'react';
import { fileSrc } from '@/components/wall-studio/paths';
import {
  editActive,
  editFailureLines,
  editRefusalOf,
  editStageLine,
  emptyHistory,
  historyReducer,
  newNonce,
  opsPaint,
  opsToSelection,
  selectedLabels,
} from './mask-model';
import { MaskEditor, segmentsFor } from './MaskEditor';
import { RadioGroup } from './RadioGroup';
import { ReplaceProducts } from './ReplaceProducts';
import type { SurfaceEditNodes } from './SurfaceEdit';
import type { WorkspaceProjectHook } from './useWorkspaceProject';
import { t } from './workspace-copy';
import { shortDate, versionName } from './workspace-model';
import styles from './workspace.module.css';

const NONE = 'none';

export function useObjectEdit({
  ws,
  online,
  withConsent,
  reloadAi,
  onCompare,
  products = false,
  productSearch = false,
  onMore,
}: {
  ws: Pick<
    WorkspaceProjectHook,
    'startEdit' | 'startSegments' | 'select' | 'restore' | 'removeVersion' | 'duplicate'
  >;
  online: boolean;
  withConsent: (run: () => void) => void;
  reloadAi: () => void;
  onCompare: (on: boolean) => void;
  /** The product catalogue is on, so "Replace with" can name a listed product. */
  products?: boolean;
  /** Product search is on too, so the list has a search box. */
  productSearch?: boolean;
  /** The full editor (add something, the light, keep parts), for what this screen does not do. */
  onMore: (version: RedesignVersion) => void;
}): {
  start: (version: RedesignVersion) => void;
  nodes: (p: WorkspaceProject) => SurfaceEditNodes;
} {
  /** The pictures of this visit, in order: the one it began on, then each applied edit (FR-6, FR-9). */
  const [trail, setTrail] = useState<string[]>([]);
  const [at, setAt] = useState(0);
  const [verb, setVerb] = useState<ObjectVerb | null>(null);
  const [words, setWords] = useState('');
  const [name, setName] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [mask, dispatch] = useReducer(historyReducer, undefined, emptyHistory);
  const [sending, setSending] = useState(false);
  const [lost, setLost] = useState(false);
  const [chainFull, setChainFull] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [finding, setFinding] = useState(false);
  const [watched, setWatched] = useState<{ id: string; draft: ObjectEditDraft } | null>(null);
  const [handled, setHandled] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const inFlight = useRef(false);
  const moveInFlight = useRef(false);
  /** The body of a press whose answer was lost: only that very body is ever sent again. */
  const lostBody = useRef<EditRegionRequest | null>(null);

  const forget = () => {
    lostBody.current = null;
    setLost(false);
    setNote(null);
    setChainFull(false);
  };
  /** Any new choice makes a new press: a lost one is never sent again with other choices. */
  const choose = (set: () => void) => {
    forget();
    setSaid(null);
    set();
  };
  const clearDraft = () => {
    forget();
    dispatch({ type: 'reset' });
    setVerb(null);
    setWords('');
    setName('');
    setPhoto(null);
    setWatched(null);
  };
  const start = (v: RedesignVersion) => {
    clearDraft();
    setSaid(null);
    setTrail([v.id]);
    setAt(0);
  };

  function nodes(p: WorkspaceProject): SurfaceEditNodes {
    const version = p.versions.find((v) => v.id === trail[at]) ?? null;
    if (!version)
      return {
        open: false,
        editor: null,
        overlay: null,
        settings: null,
        settingsFor: null,
        footer: null,
      };

    const segs = segmentsFor(p.segments ?? null, version.id);
    const segState = segs?.state ?? 'off';
    const items = segState === 'ready' ? (segs?.items ?? []) : [];
    const segRun = segState === 'ready' ? (segs?.run_id ?? null) : null;
    const active = (p.edits ?? []).find(editActive) ?? null;
    const edit = (watched && (p.edits ?? []).find((e) => e.id === watched.id)) || null;
    const running = edit !== null && active?.id === edit.id;
    const made = edit?.status === 'done' ? edit.result_version_id : null;

    // The preview is ready: show it beside the picture it was made from, once.
    if (edit && made && handled !== edit.id) {
      setHandled(edit.id);
      ws.select({ kind: 'version', versionId: made });
      onCompare(true);
    }

    const picked = selectedLabels(mask.present);
    const only = picked.length === 1 && mask.present.length === 1 ? picked[0]! : null;
    const selection = opsPaint(mask.present) ? opsToSelection(mask.present, segRun) : null;
    const draft: ObjectEditDraft = {
      verb,
      words,
      label: only ?? (picked.length > 0 ? picked.join(' and ') : name.trim() || null),
      selection,
      referenceId: verb === 'replace' ? photo : null,
    };
    const refs = p.references.filter((r) => r.status === 'ready');
    const select = (label: string) => {
      if (!segRun) return;
      choose(() => {
        setName('');
        dispatch({ type: 'set', ops: only === label ? [] : [{ kind: 'segment', label }] });
      });
    };
    const byName = () => {
      const found = findObject(name, items);
      if (found) select(found);
      else setNote(segState === 'ready' ? C.notFound : C.chooseObject);
    };

    async function send() {
      if (inFlight.current) return;
      // The very same edit after a lost answer keeps its key; any other choice is a new press.
      const next = objectEditBody(draft, { base_version_id: version!.id, nonce: newNonce() });
      const kept = lostBody.current;
      const body = kept && next && sameObjectEdit(kept, next) ? kept : next;
      if (!body) return;
      inFlight.current = true;
      setSending(true);
      setNote(null);
      setSaid(null);
      const r = await ws.startEdit(body);
      inFlight.current = false;
      setSending(false);
      if (r.ok) {
        forget();
        setWatched({ id: r.data.edit_id, draft });
        return;
      }
      if (answerLost(r)) {
        lostBody.current = body;
        setLost(true);
        setNote(C.lost);
        return;
      }
      lostBody.current = null;
      setLost(false);
      setChainFull(objectEditRefusal(r)?.chainFull === true);
      const why = editRefusalOf(r);
      if (why.kind === 'consent') reloadAi();
      setNote(why.kind === 'not_set_up' ? C.notSetUp : why.text);
    }

    async function find() {
      if (finding) return;
      setFinding(true);
      setNote(null);
      const r = await ws.startSegments({ version_id: version!.id });
      setFinding(false);
      if (!r.ok)
        setNote(r.status === 404 || r.code === 'AI_DISABLED' ? C.noFind : editRefusalOf(r).text);
    }

    /** Apply, Undo and Redo: one move of the current picture at a time; nothing is deleted. */
    async function move(
      run: () => ReturnType<typeof ws.restore>,
      then: (list: RedesignVersionList) => void,
    ) {
      if (moveInFlight.current) return;
      moveInFlight.current = true;
      setMoving(true);
      const r = await run();
      moveInFlight.current = false;
      setMoving(false);
      if (r.ok) then(r.data);
      else setNote(editRefusalOf(r).text);
    }
    const showOn = (id: string) => {
      const v = p.versions.find((x) => x.id === id);
      onCompare(false);
      ws.select(v?.kind === 'original' ? { kind: 'original' } : { kind: 'version', versionId: id });
    };
    const apply = () =>
      made &&
      void move(
        () => ws.restore(made),
        () => {
          showOn(made);
          setTrail([...trail.slice(0, at + 1), made]);
          setAt(at + 1);
          clearDraft();
          setSaid(C.applied);
        },
      );
    /** AI-05 FR-3: Discard takes the preview away, so it does not stand among the versions. */
    const discard = () =>
      made &&
      void move(
        () => ws.removeVersion(made),
        () => {
          showOn(version.id);
          clearDraft();
        },
      );
    const step = (to: number, line: string) => {
      const id = trail[to];
      if (id)
        void move(
          () => ws.restore(id),
          () => {
            showOn(id);
            setAt(to);
            clearDraft();
            setSaid(line);
          },
        );
    };
    const newStart = () =>
      void move(
        () => ws.duplicate(version.id, true),
        (r) => {
          // The new version is the project's current picture: the twenty edits start again there.
          clearDraft();
          setSaid(null);
          if (r.current_version_id) {
            setTrail([r.current_version_id]);
            setAt(0);
            showOn(r.current_version_id);
          }
        },
      );

    const canFind = segState === 'none' || segState === 'failed';
    const button = (action: string, label: string, onClick: () => void, disabled = false) => (
      <button
        type="button"
        className={styles.iconButton}
        data-object-action={action}
        disabled={disabled}
        onClick={onClick}
      >
        {label}
      </button>
    );

    const verbs = (
      <>
        <h3 className={styles.eyebrow}>{only ? objectName(only) : C.marked}</h3>
        <RadioGroup
          label={C.title}
          choices={OBJECT_VERBS.map((v) => ({ value: v, label: C.verbs[v] }))}
          value={verb}
          onChange={(v) => choose(() => setVerb(v))}
        />
        {verb && verb !== 'remove' ? (
          <label className={styles.label}>
            {C.words[verb]}
            <input
              className={styles.input}
              data-object-words=""
              value={words}
              maxLength={OBJECT_WORDS_MAX}
              placeholder={C.examples[verb]}
              onChange={(e) => choose(() => setWords(e.target.value))}
            />
          </label>
        ) : null}
        {verb === 'replace' && products ? (
          <ReplaceProducts
            key={only ?? NONE}
            object={only}
            words={words}
            online={online}
            search={productSearch}
            onPick={(line) => choose(() => setWords(line))}
          />
        ) : null}
        {verb === 'replace' && refs.length > 0 ? (
          <>
            <h3 className={styles.eyebrow}>{C.photo}</h3>
            <RadioGroup
              label={C.photo}
              choices={[
                { value: NONE, label: C.noPhoto },
                ...refs.map((r, i) => ({ value: r.id, label: t('ws.refs.alt', { n: i + 1 }) })),
              ]}
              value={photo ?? NONE}
              onChange={(v) => choose(() => setPhoto(v === NONE ? null : v))}
            />
          </>
        ) : null}
      </>
    );

    const picker = (
      <>
        <p className={styles.help}>{C.intro}</p>
        {canFind ? (
          <p>
            {button(
              'find',
              finding ? C.finding : C.find,
              () => withConsent(() => void find()),
              !online || finding,
            )}{' '}
            <span className={styles.help}>{C.findNote}</span>
          </p>
        ) : items.length === 0 ? (
          <p role="status">
            {segState === 'loading' ? C.finding : segState === 'ready' ? C.noneFound : C.noFind}
          </p>
        ) : (
          <>
            <RadioGroup
              label={C.listLabel}
              choices={items.map((o) => ({ value: o.label, label: objectName(o.label) }))}
              value={only ?? NONE}
              onChange={select}
            />
            <form
              className={styles.row}
              onSubmit={(e) => {
                e.preventDefault();
                byName();
              }}
            >
              <input
                className={styles.input}
                aria-label={C.nameLabel}
                data-object-name=""
                value={name}
                maxLength={60}
                placeholder={C.namePlaceholder}
                onChange={(e) => choose(() => setName(e.target.value))}
              />
              <button type="submit" className={styles.iconButton} disabled={!name.trim()}>
                {C.choose}
              </button>
            </form>
          </>
        )}
        {selection ? verbs : null}
        <button
          type="button"
          className={styles.linkButton}
          data-object-action="more"
          onClick={() => {
            setTrail([]);
            clearDraft();
            onMore(version);
          }}
        >
          {C.more}
        </button>
      </>
    );

    const failed = edit !== null && !editActive(edit) && edit.status !== 'done';
    const still = !online || moving || running;
    const settings = (
      <section className={styles.section} aria-label={C.title} data-object-panel="">
        <div className={styles.row}>
          <h2 className="t-title-3">{C.title}</h2>
          {trail.length > 1 && !made ? (
            <>
              {button('undo', C.undo, () => step(at - 1, C.undone), still || at === 0)}
              {button(
                'redo',
                C.redo,
                () => step(at + 1, C.redone),
                still || at >= trail.length - 1,
              )}
            </>
          ) : null}
          <button
            type="button"
            className={styles.linkButton}
            data-object-action="close"
            onClick={() => {
              if (made) showOn(version.id);
              setTrail([]);
              clearDraft();
              setSaid(null);
            }}
          >
            {trail.length > 1 ? C.close : C.cancel}
          </button>
        </div>
        {online ? null : <p role="status">{C.offline}</p>}
        {said ? (
          <p role="status" data-object-said="">
            {said}
          </p>
        ) : null}
        {note ? (
          <p role="alert" className={styles.error} data-object-note="">
            {note}
          </p>
        ) : null}
        {chainFull ? button('start-new', C.startNew, newStart, still) : null}
        {failed ? (
          <p role="alert" className={styles.error} data-object-failed="">
            {edit.use_returned ? C.failed : editFailureLines(edit).join(' ')}
          </p>
        ) : null}
        {made && watched ? (
          <div className={styles.section} data-object-result="">
            <p role="status">{objectEditDone(watched.draft)}</p>
            <p>
              <HonestyLabel kind="ai_concept" />
            </p>
            <div className={styles.row}>
              {button('discard', C.discard, () => void discard(), moving || !online)}
              {button('again', C.tryAgain, () => {
                showOn(version.id);
                setWatched(null);
                forget();
              })}
            </div>
          </div>
        ) : (
          picker
        )}
      </section>
    );

    const left = p.edit_uses?.remaining ?? null;
    const reset = p.edit_uses?.reset_at;
    const reason = !online
      ? C.offline
      : p.edits_state === 'not_set_up'
        ? C.notSetUp
        : sending || running
          ? C.previewing
          : active
            ? C.busy
            : lost && !objectEditMissing(draft)
              ? null
              : left === 0
                ? reset
                  ? t('ws.edit.limit', { date: shortDate(reset) })
                  : t('ws.err.ai_limit_reached_no_date')
                : objectEditMissing(draft);
    const cost = `${C.cost}${left === null ? '' : ` ${left} left.`} ${C.previewNote}`;
    const primary = (action: string, label: string, onClick: () => void, disabled: boolean) => (
      <button
        type="button"
        className={styles.genButton}
        data-object-action={action}
        aria-disabled={disabled}
        aria-describedby="ws-object-line"
        onClick={() => {
          if (!disabled) onClick();
        }}
      >
        {label}
      </button>
    );
    const footer = made ? (
      <div className={styles.gen}>
        {primary('apply', C.apply, () => void apply(), !online || moving)}
      </div>
    ) : (
      <div className={styles.gen}>
        {primary(
          'preview',
          sending || running ? C.previewing : lost ? C.tryAgain : C.preview,
          () => withConsent(() => void send()),
          reason !== null,
        )}
        <p id="ws-object-line" className={styles.genLine} data-object-cost="">
          {reason ?? cost}
        </p>
      </div>
    );

    // On a phone or tablet: open once an object is chosen and for anything to read; closed while the
    // picture itself is what matters (choosing by touch, waiting, the preview).
    const settingsFor =
      sending || running ? null : note || failed ? 'note' : !made && only ? 'choose' : null;

    return {
      open: true,
      settingsFor,
      editor:
        made || running ? null : (
          <MaskEditor
            key={version.id}
            src={fileSrc(version.file_id)}
            alt={versionName(version)}
            history={mask}
            dispatch={dispatch}
            segments={p.segments ?? null}
            baseVersionId={version.id}
            onFindObjects={online ? () => withConsent(() => void find()) : null}
            onWhole={() => setNote(C.chooseObject)}
            featherPx={p.limits.edit_feather_px}
            aiChip={
              version.kind === 'ai_edit' ? 'ai_edit' : version.made_with_ai ? 'ai_image' : null
            }
            disabled={sending}
          />
        ),
      overlay:
        running && edit ? (
          <div className={styles.editStage} role="status" data-edit-stage={edit.stage}>
            <p>{editStageLine(edit.stage)}</p>
          </div>
        ) : null,
      settings,
      footer,
    };
  }

  return { start, nodes };
}
