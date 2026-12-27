'use client';

/*
 * AI-06 (`mvx_ai_surfaces`) on the web: "Surfaces and light" on a finished picture, the same rules
 * and words as the phone (`SURFACE_COPY`, `surfaceEditsBody` in contracts). Only "Make the preview"
 * on the confirm step spends, and it names the count first. A double click is one press (the ref is
 * set before any await); a press whose answer was lost is sent again as the very same body. Apply,
 * Reset and Cancel only choose which picture is shown or current.
 */

import {
  EMPTY_SURFACE_DRAFT,
  SURFACE_BASICS,
  SURFACE_COPY as C,
  SURFACE_FLOORS,
  SURFACE_WALL_FINISHES,
  SurfaceLabel,
  addRecentColour,
  answerLost,
  colourName,
  draftUses,
  draftWords,
  finishesFor,
  parseRecentColours,
  designMoodboard,
  projectColours,
  styleColours,
  surfaceEditsBody,
  surfaceSegment,
  surfaceUsesLine,
  unplacedSurface,
  withLight,
  withPick,
  type CatalogueFinish,
  type MaskSelection,
  type RedesignVersion,
  type SurfaceDraft,
  type SurfaceEditsRequest,
  type SurfacePick,
  type WorkspaceEdit,
  type WorkspaceProject,
} from '@tatva/contracts';
import { HonestyLabel } from '@tatva/ui-web/states/HonestyLabel';
import { useEffect, useReducer, useRef, useState, type ReactNode } from 'react';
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
} from './mask-model';
import { MaskEditor, segmentsFor } from './MaskEditor';
import { fileSrc } from '@/components/wall-studio/paths';
import { MoodboardColours } from './MoodboardColours';
import { RadioGroup } from './RadioGroup';
import type { WorkspaceProjectHook } from './useWorkspaceProject';
import { readFinishes } from './workspace-client';
import { shortDate, versionName } from './workspace-model';
import { t } from './workspace-copy';
import styles from './workspace.module.css';

const RECENTS_KEY = 'tatva.surface.recents';
const TIMES = ['auto', 'morning', 'daylight', 'golden_hour', 'evening', 'night'] as const;
const LAMPS = ['auto', 'off', 'warm', 'mixed'] as const;
const NONE = 'none';

function Swatches({
  title,
  colours,
  value,
  onPick,
}: {
  title: string;
  colours: readonly string[];
  value: string | null;
  onPick: (hex: string) => void;
}) {
  if (colours.length === 0) return null;
  return (
    <div className={styles.section}>
      <h3 className={styles.eyebrow}>{title}</h3>
      <div role="group" aria-label={title} className={styles.surfaceSwatches}>
        {colours.map((hex) => (
          <button
            key={hex}
            type="button"
            aria-pressed={value === hex}
            aria-label={colourName(hex)}
            title={`${colourName(hex)} ${hex}`}
            className={styles.surfaceSwatch}
            style={{ backgroundColor: hex }}
            onClick={() => onPick(hex)}
          >
            {value === hex ? (
              <span aria-hidden="true" className={styles.surfaceCheck}>
                ✓
              </span>
            ) : null}
          </button>
        ))}
      </div>
    </div>
  );
}

function ColourCompare({ edit }: { edit: WorkspaceEdit }) {
  return (
    <>
      {(edit.surfaces?.colours ?? []).map((k) => (
        <div key={k.surface} data-surface-colours={k.surface}>
          <p className={styles.label}>{C.surfaces[k.surface]}</p>
          <div className={styles.surfaceSwatches}>
            {(
              [
                [C.youChose, k.chosen_hex],
                [C.cameOutAs, k.measured_hex],
              ] as const
            ).map(([label, hex]) => (
              <figure key={label} className={styles.surfacePair}>
                <span
                  role="img"
                  aria-label={colourName(hex)}
                  className={styles.surfaceSwatch}
                  style={{ backgroundColor: hex }}
                />
                <figcaption className={styles.help}>{label}</figcaption>
              </figure>
            ))}
          </div>
          {k.close ? null : <p data-surface-different="">{C.different}</p>}
        </div>
      ))}
    </>
  );
}

export interface SurfaceEditNodes {
  open: boolean;
  /** The mask editor while an area is marked, else null. */
  editor: ReactNode;
  overlay: ReactNode;
  settings: ReactNode;
  /** What the left panel must show now; null while the picture is what matters. */
  settingsFor: string | null;
  footer: ReactNode;
}

export function useSurfaceEdit({
  ws,
  online,
  withConsent,
  reloadAi,
  onCompare,
  styleSlug,
  moodboards = false,
}: {
  ws: Pick<WorkspaceProjectHook, 'startSurfaceEdits' | 'startSegments' | 'select' | 'restore'>;
  online: boolean;
  withConsent: (run: () => void) => void;
  reloadAi: () => void;
  onCompare: (on: boolean) => void;
  styleSlug: string | null;
  /** Moodboards and their palettes are on, so a surface can take a moodboard's colour. */
  moodboards?: boolean;
}): { start: (v: RedesignVersion) => void; nodes: (p: WorkspaceProject) => SurfaceEditNodes } {
  const [base, setBase] = useState<string | null>(null);
  const [draft, setDraft] = useState<SurfaceDraft>(EMPTY_SURFACE_DRAFT);
  const [marks, setMarks] = useState<Partial<Record<SurfaceLabel, MaskSelection>>>({});
  const [tab, setTab] = useState<'surfaces' | 'light'>('surfaces');
  const [surface, setSurface] = useState<SurfaceLabel>('walls');
  const [marking, setMarking] = useState(false);
  const [mask, dispatch] = useReducer(historyReducer, undefined, emptyHistory);
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [lost, setLost] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [finding, setFinding] = useState(false);
  const [watched, setWatched] = useState<string | null>(null);
  const [handled, setHandled] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useState(false);
  const [recents, setRecents] = useState<string[]>([]);
  const [finishes, setFinishes] = useState<readonly CatalogueFinish[]>([]);
  const inFlight = useRef(false);
  /** The body of a press whose answer was lost: only that very body is ever sent again. */
  const lostBody = useRef<SurfaceEditsRequest | null>(null);

  const isOpen = base !== null;
  useEffect(() => {
    if (!isOpen) return;
    const ctl = new AbortController();
    // Finish names are optional: without them the material choices work the same.
    void readFinishes({ signal: ctl.signal }).then((r) => {
      if (r.ok && !ctl.signal.aborted) setFinishes(r.data.data);
    });
    return () => ctl.abort();
  }, [isOpen]);

  const forget = () => {
    lostBody.current = null;
    setLost(false);
    setConfirming(false);
    setNote(null);
  };
  const clearAll = () => {
    forget();
    setDraft(EMPTY_SURFACE_DRAFT);
    setMarks({});
    setMarking(false);
    setWatched(null);
    setApplied(false);
  };
  const start = (v: RedesignVersion) => {
    clearAll();
    try {
      setRecents(parseRecentColours(window.localStorage.getItem(RECENTS_KEY)));
    } catch {
      setRecents([]);
    }
    setTab('surfaces');
    setSurface('walls');
    setBase(v.id);
  };

  function nodes(p: WorkspaceProject): SurfaceEditNodes {
    const version = base ? (p.versions.find((v) => v.id === base) ?? null) : null;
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
    const active = (p.edits ?? []).find(editActive) ?? null;
    const edit = (watched && (p.edits ?? []).find((e) => e.id === watched)) || null;
    const running = edit !== null && active?.id === edit.id;
    const made = edit?.status === 'done' ? edit.result_version_id : null;

    // The preview is ready: show it beside the picture it was made from, once.
    if (edit && made && handled !== edit.id) {
      setHandled(edit.id);
      ws.select({ kind: 'version', versionId: made });
      onCompare(true);
    }

    const uses = draftUses(draft);
    const finishName = (slug: string) => finishes.find((f) => f.slug === slug)?.label ?? null;
    const missing = unplacedSurface(draft, items, marks);
    const change = (next: SurfaceDraft | null) => {
      if (!next) {
        setNote(C.tooMany);
        return;
      }
      forget();
      setDraft(next);
    };
    const pick = (value: SurfacePick | null) => change(withPick(draft, surface, value));
    const pickColour = (hex: string) => {
      pick({ colour_hex: hex });
      const next = addRecentColour(recents, hex);
      setRecents(next);
      try {
        window.localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
      } catch {
        // Private browsing: the colours are only kept for this visit.
      }
    };

    const send = async () => {
      if (inFlight.current) return;
      inFlight.current = true;
      const body =
        lostBody.current ??
        surfaceEditsBody(draft, marks, {
          base_version_id: version.id,
          nonce: newNonce(),
          confirmed_uses: uses,
        });
      setConfirming(false);
      setSending(true);
      setNote(null);
      const r = await ws.startSurfaceEdits(body);
      inFlight.current = false;
      setSending(false);
      if (r.ok) {
        lostBody.current = null;
        setLost(false);
        setApplied(false);
        setWatched(r.data.edit_id);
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
      const why = editRefusalOf(r);
      if (why.kind === 'consent') reloadAi();
      setNote(
        JSON.stringify(r.details ?? {}).includes('surface_not_found')
          ? C.markFirst
          : why.kind === 'not_set_up'
            ? C.editsNotSetUp
            : why.text,
      );
    };
    const find = async () => {
      if (finding) return;
      setFinding(true);
      setNote(null);
      const r = await ws.startSegments({ version_id: version.id, surfaces: true });
      setFinding(false);
      if (!r.ok) setNote(r.status === 404 ? C.notSetUp : editRefusalOf(r).text);
    };
    const apply = async () => {
      if (!made || applying) return;
      setApplying(true);
      const r = await ws.restore(made);
      setApplying(false);
      if (r.ok) {
        onCompare(false);
        setApplied(true);
        setNote(null);
      } else setNote(editRefusalOf(r).text);
    };
    const back = () => {
      onCompare(false);
      ws.select(
        version.kind === 'original'
          ? { kind: 'original' }
          : { kind: 'version', versionId: version.id },
      );
    };
    const close = () => {
      setBase(null);
      clearAll();
    };

    const chosen = draft.picks[surface];
    const colour = chosen && 'colour_hex' in chosen ? chosen.colour_hex : null;
    const styleRow = styleColours(styleSlug);
    const projectRow = projectColours(p).filter((h) => !styleRow.includes(h));
    const basics = projectRow.length + styleRow.length === 0 ? SURFACE_BASICS : [];
    const recentRow = recents.filter((h) => ![...projectRow, ...styleRow, ...basics].includes(h));
    const named = finishesFor(chosen, finishes);
    const vastu = p.settings.vastu === 'on' ? (p.vastu?.lines ?? []) : [];
    const canFind = segState === 'none' || segState === 'failed';

    const surfacesTab = (
      <>
        <RadioGroup
          label={C.tabSurfaces}
          choices={SurfaceLabel.options.map((l) => ({ value: l, label: C.surfaces[l] }))}
          value={surface}
          onChange={setSurface}
        />
        <p className={styles.help} role="status" data-surface-place="">
          {marks[surface]
            ? C.marked
            : surfaceSegment(surface, items)
              ? C.surfaces[surface]
              : segState === 'ready'
                ? C.notFound
                : segState === 'loading' || finding
                  ? C.finding
                  : canFind
                    ? C.markFirst
                    : C.notSetUp}
        </p>
        <div className={styles.row}>
          {canFind ? (
            <button
              type="button"
              className={styles.iconButton}
              data-surface-action="find"
              disabled={!online || finding}
              title={C.findNote}
              onClick={() => withConsent(() => void find())}
            >
              {C.find}
            </button>
          ) : null}
          <button
            type="button"
            className={styles.iconButton}
            data-surface-action="mark"
            onClick={() => {
              dispatch({ type: 'reset' });
              setNote(null);
              setMarking(true);
            }}
          >
            {marks[surface] ? C.markAgain : C.mark}
          </button>
        </div>
        {vastu.length > 0 ? (
          <div className={styles.vastuPanel} data-surface-vastu="">
            <h3 className={styles.eyebrow}>{C.vastuTitle}</h3>
            <ul>
              {vastu.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <p className={styles.help}>{C.vastuNote}</p>
          </div>
        ) : null}
        {surface === 'floor' ? (
          <RadioGroup
            label={C.material}
            choices={[
              { value: NONE, label: C.keep },
              ...SURFACE_FLOORS.map((f) => ({ value: f, label: C.floors[f] })),
            ]}
            value={chosen && 'floor' in chosen ? chosen.floor : NONE}
            onChange={(v) => {
              const f = SURFACE_FLOORS.find((x) => x === v);
              pick(f ? { floor: f } : null);
            }}
          />
        ) : (
          <>
            {surface === 'ceiling' ? (
              <RadioGroup
                label={C.surfaces.ceiling}
                choices={[
                  { value: NONE, label: C.keep },
                  { value: 'lighter', label: C.ceilingLighter },
                ]}
                value={chosen && 'ceiling' in chosen ? 'lighter' : NONE}
                onChange={(v) => pick(v === 'lighter' ? { ceiling: 'lighter' } : null)}
              />
            ) : null}
            <Swatches
              title={C.fromProject}
              colours={projectRow}
              value={colour}
              onPick={pickColour}
            />
            {moodboards ? (
              <MoodboardColours boardId={designMoodboard(p)} online={online}>
                {(title, colours) => (
                  <Swatches title={title} colours={colours} value={colour} onPick={pickColour} />
                )}
              </MoodboardColours>
            ) : null}
            <Swatches title={C.fromStyle} colours={styleRow} value={colour} onPick={pickColour} />
            <Swatches title={C.recent} colours={recentRow} value={colour} onPick={pickColour} />
            <Swatches title={C.basics} colours={basics} value={colour} onPick={pickColour} />
            {surface === 'walls' || surface === 'accent_wall' ? (
              <RadioGroup
                label={C.finish}
                choices={[
                  { value: NONE, label: C.keep },
                  ...SURFACE_WALL_FINISHES.map((f) => ({ value: f, label: C.walls[f] })),
                ]}
                value={chosen && 'wall_finish' in chosen ? chosen.wall_finish : NONE}
                onChange={(v) => {
                  const f = SURFACE_WALL_FINISHES.find((x) => x === v);
                  pick(f ? { wall_finish: f } : null);
                }}
              />
            ) : null}
          </>
        )}
        {named.length > 0 && chosen && !('colour_hex' in chosen) && !('ceiling' in chosen) ? (
          <RadioGroup
            label={C.finishName}
            choices={[
              { value: NONE, label: C.noFinishName },
              ...named.map((f) => ({ value: f.slug, label: f.label })),
            ]}
            value={chosen.finish ?? NONE}
            onChange={(v) => {
              const finish = v === NONE ? {} : { finish: v };
              pick(
                'floor' in chosen
                  ? { floor: chosen.floor, ...finish }
                  : { wall_finish: chosen.wall_finish, ...finish },
              );
            }}
          />
        ) : null}
        {chosen ? (
          <button type="button" className={styles.linkButton} onClick={() => pick(null)}>
            {`${C.clear}: ${C.surfaces[surface]}`}
          </button>
        ) : null}
        <p className={styles.help}>{C.paintNote}</p>
      </>
    );

    const lightTab = (
      <>
        <p>
          <span className={styles.badge} data-surface-early="">
            {C.early}
          </span>{' '}
          <span className={styles.help}>{C.earlyNote}</span>
        </p>
        <h3 className={styles.eyebrow}>{C.timeOfDay}</h3>
        <RadioGroup
          label={C.timeOfDay}
          choices={TIMES.map((v) => ({ value: v, label: C.times[v] }))}
          value={draft.light.time_of_day}
          onChange={(v) => change(withLight(draft, { time_of_day: v }))}
        />
        <h3 className={styles.eyebrow}>{C.lampWarmth}</h3>
        <RadioGroup
          label={C.lampWarmth}
          choices={LAMPS.map((v) => ({ value: v, label: C.lamps[v] }))}
          value={draft.light.fixtures}
          onChange={(v) => change(withLight(draft, { fixtures: v }))}
        />
      </>
    );

    const failed = edit !== null && !editActive(edit) && edit.status !== 'done';
    const settings = (
      <section className={styles.section} aria-label={C.title} data-surface-panel="">
        <div className={styles.row}>
          <h2 className="t-title-3">{C.title}</h2>
          <button
            type="button"
            className={styles.linkButton}
            data-surface-action="cancel"
            onClick={() => {
              if (marking) return setMarking(false);
              if (!applied) back();
              close();
            }}
          >
            {applied ? C.close : C.cancel}
          </button>
        </div>
        {online ? null : <p role="status">{C.offline}</p>}
        {note ? (
          <p role="alert" className={styles.error} data-surface-note="">
            {note}
          </p>
        ) : null}
        {failed ? (
          <p role="alert" className={styles.error} data-surface-failed="">
            {edit.use_returned ? C.failed : editFailureLines(edit).join(' ')}
          </p>
        ) : null}
        {marking ? (
          <p>{`${C.mark}: ${C.surfaces[surface]}`}</p>
        ) : edit && made ? (
          <div className={styles.section} data-surface-result="">
            <ul>
              {(edit.surfaces?.changes ?? []).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <ColourCompare edit={edit} />
            <p>
              <HonestyLabel kind="ai_concept" />
            </p>
            {edit.surfaces?.early_light ? (
              <p className={styles.help}>{`${C.early}. ${C.earlyNote}`}</p>
            ) : null}
            {applied ? (
              <p role="status">{C.applied}</p>
            ) : (
              <div className={styles.row}>
                <button
                  type="button"
                  className={styles.iconButton}
                  data-surface-action="reset"
                  title={C.resetHint}
                  onClick={() => {
                    back();
                    clearAll();
                  }}
                >
                  {C.reset}
                </button>
                <button
                  type="button"
                  className={styles.iconButton}
                  data-surface-action="again"
                  onClick={() => {
                    back();
                    setWatched(null);
                    forget();
                    setConfirming(true);
                  }}
                >
                  {C.tryAgain}
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            <p className={styles.help}>{C.intro}</p>
            <RadioGroup
              kind="segment"
              label={C.title}
              choices={[
                { value: 'surfaces' as const, label: C.tabSurfaces },
                { value: 'light' as const, label: C.tabLight },
              ]}
              value={tab}
              onChange={setTab}
            />
            {tab === 'surfaces' ? surfacesTab : lightTab}
          </>
        )}
      </section>
    );

    const left = p.edit_uses?.remaining ?? null;
    const reset = p.edit_uses?.reset_at;
    const reason = !online
      ? C.offline
      : p.edits_state === 'not_set_up'
        ? C.editsNotSetUp
        : sending || running
          ? C.previewing
          : active
            ? C.busy
            : uses === 0
              ? C.choose
              : left === 0
                ? reset
                  ? t('ws.edit.limit', { date: shortDate(reset) })
                  : t('ws.err.ai_limit_reached_no_date')
                : left !== null && left < uses
                  ? C.notEnough
                  : missing
                    ? `${C.surfaces[missing]}: ${C.markFirst}`
                    : null;
    const cost = `${surfaceUsesLine(uses)}${left === null ? '' : ` ${left} left.`}`;

    const primary = (
      action: string,
      label: string,
      onClick: () => void,
      disabled = false,
      line?: string,
    ) => (
      <div className={styles.gen}>
        <button
          type="button"
          className={styles.genButton}
          data-surface-action={action}
          aria-disabled={disabled}
          aria-describedby={line ? 'ws-surface-line' : undefined}
          onClick={() => {
            if (!disabled) onClick();
          }}
        >
          {label}
        </button>
        {line ? (
          <p id="ws-surface-line" className={styles.genLine}>
            {line}
          </p>
        ) : null}
      </div>
    );

    const footer = marking ? (
      primary(
        'mark-done',
        C.markDone,
        () => {
          const selection = opsToSelection(mask.present, null);
          if (!selection) return setNote(C.markFirst);
          forget();
          setMarks((m) => ({ ...m, [surface]: selection }));
          setMarking(false);
        },
        !opsPaint(mask.present),
        note ?? undefined,
      )
    ) : made ? (
      applied ? (
        primary('close', C.close, close)
      ) : (
        primary('apply', C.apply, () => void apply(), !online || applying)
      )
    ) : confirming && !reason ? (
      <div className={styles.gen} role="group" aria-label={C.confirmTitle} data-surface-confirm="">
        <p className={styles.label}>{C.confirmTitle}</p>
        <ul>
          {draftWords(draft, finishName).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p data-surface-cost="">{cost}</p>
        <p className={styles.help}>{C.previewNote}</p>
        <button
          type="button"
          className={styles.genButton}
          data-surface-action="make"
          onClick={() => withConsent(() => void send())}
        >
          {C.confirm}
        </button>
        <button
          type="button"
          className={styles.iconButton}
          data-surface-action="not-now"
          onClick={() => setConfirming(false)}
        >
          {C.notNow}
        </button>
      </div>
    ) : (
      primary(
        'preview',
        sending || running ? C.previewing : lost ? C.tryAgain : C.preview,
        // A lost press was already confirmed; it is the same press, not a new one.
        () => (lost ? void send() : setConfirming(true)),
        reason !== null,
        reason ?? cost,
      )
    );

    // On a phone or tablet the choices sit in a drawer: open for choosing and for anything to read,
    // closed while the picture itself is what matters.
    const settingsFor =
      marking || sending || running
        ? null
        : note || failed
          ? 'note'
          : applied
            ? 'applied'
            : made || confirming
              ? null
              : 'choose';

    return {
      open: true,
      settingsFor,
      editor: marking ? (
        <MaskEditor
          key={version.id}
          src={fileSrc(version.file_id)}
          alt={versionName(version)}
          history={mask}
          dispatch={dispatch}
          segments={null}
          baseVersionId={version.id}
          onFindObjects={null}
          onWhole={() => setNote(C.markFirst)}
          featherPx={p.limits.edit_feather_px}
          aiChip={version.kind === 'ai_edit' ? 'ai_edit' : version.made_with_ai ? 'ai_image' : null}
        />
      ) : null,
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
