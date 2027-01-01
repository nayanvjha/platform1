/*
 * AI-06 (`mvx_ai_surfaces`): "Surfaces and light" on a finished picture. Up to three changes (walls,
 * an accent wall, the floor, the ceiling, cabinet fronts, the light) are chosen here and previewed
 * in one press. The words, the count and the body come from contracts, the same as the web.
 *
 * What spends: only "Make the preview" on the confirm card, which names the count. Finding
 * surfaces, choosing, marking, Apply, Reset and Cancel spend nothing. A double tap is one press
 * (the ref is set before any await), and a press whose answer was lost is sent again with the same
 * nonce, so the server answers with the edit it already has.
 *
 * A preview is a version that is not current: Apply makes it current, Reset and Cancel go back to
 * the picture it was made from, and it stays in History either way.
 */

import {
  EMPTY_SURFACE_DRAFT,
  SURFACE_BASICS,
  SURFACE_COPY,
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
  type LightFixtures,
  type MaskSelection,
  type RedesignVersion,
  type SurfaceDraft,
  type SurfaceEditsRequest,
  type SurfacePick,
  type TimeOfDay,
  type WorkspaceEdit,
  type WorkspaceProject,
} from '@tatva/contracts';
import { uuidV4 } from '@tatva/core';
import { Icon } from '@tatva/icons/native';
import { HonestyLabel } from '@/components/states/StateKit';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { workspaceApi, type WorkspaceProjectHook } from '@/lib/workspace';
import { radius, size, space } from '@/theme';
import { workspaceColor as c } from '@/theme/workspace';
import {
  activeEditOf,
  editFailed,
  editFailureLine,
  editRefusalOf,
  editStageLine,
  limitLine,
  opsPaint,
  opsToSelection,
  segmentsView,
  selectionCoversNothing,
  type BrushSize,
} from './edit-model';
import { MaskEditor, useMaskHistory, type MaskTool } from './MaskEditor';
import { MoodboardColours } from './MoodboardColours';
import { PROPOSAL_COPY } from './proposal';
import { versionName } from './workspace-model';
import { WsButton, WsChips, WsNote, WsSection, WsSegmented, WsTag, WsText } from './ws-kit';

const RECENTS_KEY = 'tatva.surface.recents';
const SWATCH = 56;
const C = SURFACE_COPY;
const TIMES = ['auto', 'morning', 'daylight', 'golden_hour', 'evening', 'night'] as const;
const LAMPS = ['auto', 'off', 'warm', 'mixed'] as const;
const NONE = 'none';

/** One row of colours, four to a row on a 360 dp phone, each named by its colour family. */
export function SurfaceSwatches({
  title,
  colours,
  value,
  onPick,
  testID,
}: {
  title: string;
  colours: readonly string[];
  value: string | null;
  onPick: (hex: string) => void;
  testID?: string;
}) {
  if (colours.length === 0) return null;
  return (
    <WsSection title={title}>
      <View
        style={s.swatches}
        accessibilityRole="radiogroup"
        accessibilityLabel={title}
        testID={testID}
      >
        {colours.map((hex) => {
          const on = value === hex;
          return (
            <Pressable
              key={hex}
              accessibilityRole="radio"
              accessibilityLabel={colourName(hex)}
              accessibilityHint={hex}
              accessibilityState={{ checked: on }}
              onPress={() => onPick(hex)}
              style={[s.swatch, { backgroundColor: hex }, on && s.swatchOn]}
            >
              {on ? (
                <View style={s.check}>
                  <Icon name="check" size={size.iconSm} color={c.textPrimary} />
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </WsSection>
  );
}

/** "You chose" beside "Came out as", and the plain line when they differ. */
export function ColourCompare({ edit }: { edit: WorkspaceEdit }) {
  const colours = edit.surfaces?.colours ?? [];
  if (colours.length === 0) return null;
  return (
    <View style={s.gap} testID="surface-colours">
      {colours.map((k) => (
        <View key={k.surface} style={s.gap}>
          <WsText variant="label">{C.surfaces[k.surface]}</WsText>
          <View style={s.pair}>
            {(
              [
                [C.youChose, k.chosen_hex],
                [C.cameOutAs, k.measured_hex],
              ] as const
            ).map(([label, hex]) => (
              <View
                key={label}
                style={s.pairItem}
                accessible
                accessibilityLabel={`${C.surfaces[k.surface]}. ${label}: ${colourName(hex)}`}
              >
                <View style={[s.swatch, { backgroundColor: hex }]} />
                <WsText variant="caption" tone="secondary">
                  {label}
                </WsText>
              </View>
            ))}
          </View>
          {k.close ? null : (
            <WsText variant="small" testID="surface-different">
              {C.different}
            </WsText>
          )}
        </View>
      ))}
    </View>
  );
}

export interface SurfaceEditPieces {
  open: boolean;
  /** The mask editor while an area is being marked, else null (the picture shows as usual). */
  canvas: ReactNode;
  overlay: ReactNode;
  settings: (openFull?: () => void) => ReactNode;
  footer: ReactNode;
}

export interface SurfaceEditApi {
  start: (version: RedesignVersion) => void;
  pieces: (p: WorkspaceProject) => SurfaceEditPieces;
}

export function useSurfaceEdit({
  ws,
  online,
  withConsent,
  askConsent,
  reloadAi,
  onCompare,
  styleSlug,
  editsLeft,
  moodboards = false,
}: {
  ws: Pick<WorkspaceProjectHook, 'startSurfaceEdits' | 'startSegments' | 'select' | 'restore'>;
  online: boolean;
  withConsent: (run: () => void) => void;
  askConsent: (run: () => void, onCancel?: () => void) => void;
  reloadAi: () => void;
  onCompare: (on: boolean) => void;
  styleSlug: string | null;
  /** The server's edit allowance, when it is known. */
  editsLeft: { remaining: number; limit: number } | null;
  /** Moodboards and their palettes are on, so a surface can take a moodboard's colour. */
  moodboards?: boolean;
}): SurfaceEditApi {
  const [base, setBase] = useState<string | null>(null);
  const [draft, setDraft] = useState<SurfaceDraft>(EMPTY_SURFACE_DRAFT);
  const [marks, setMarks] = useState<Partial<Record<SurfaceLabel, MaskSelection>>>({});
  const [tab, setTab] = useState<'surfaces' | 'light'>('surfaces');
  const [surface, setSurface] = useState<SurfaceLabel>('walls');
  const [marking, setMarking] = useState(false);
  const [tool, setTool] = useState<MaskTool>('brush');
  const [brush, setBrush] = useState<BrushSize>('large');
  const history = useMaskHistory();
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
    let live = true;
    void SecureStore.getItemAsync(RECENTS_KEY)
      .then((raw) => live && setRecents(parseRecentColours(raw)))
      .catch(() => undefined);
    // Finish names are optional: without them the material chips work the same.
    void workspaceApi
      .finishes()
      .then((r) => live && r.ok && setFinishes(r.data.data))
      .catch(() => undefined);
    return () => {
      live = false;
    };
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
    setBase(v.id);
    setTab('surfaces');
    setSurface('walls');
  };

  function pieces(p: WorkspaceProject): SurfaceEditPieces {
    const version = base ? (p.versions.find((v) => v.id === base) ?? null) : null;
    if (!version)
      return { open: false, canvas: null, overlay: null, settings: () => null, footer: null };

    const segView = segmentsView(p.segments, version.id);
    const segments = segView === 'ready' ? (p.segments?.items ?? []) : [];
    const active = activeEditOf(p);
    const edit = (watched && p.edits.find((e) => e.id === watched)) || null;
    const running = edit !== null && active?.id === edit.id;
    const made = edit?.status === 'done' ? edit.result_version_id : null;

    // The preview is ready: show it beside the picture it was made from, once.
    if (edit && made && handled !== edit.id) {
      setHandled(edit.id);
      ws.select({ kind: 'version', versionId: made });
      onCompare(true);
    }

    const uses = draftUses(draft);
    const finishName = (id: string) => finishes.find((f) => f.slug === id)?.label ?? null;
    const missing = unplacedSurface(draft, segments, marks);

    /** Any new choice makes a new press: the old one is never sent again with other choices. */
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
      void SecureStore.setItemAsync(RECENTS_KEY, JSON.stringify(next)).catch(() => undefined);
    };

    async function send() {
      if (inFlight.current) return;
      inFlight.current = true;
      const body =
        lostBody.current ??
        surfaceEditsBody(draft, marks, {
          base_version_id: version!.id,
          nonce: uuidV4(),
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
        // No answer: the press may have arrived, so only this same press can be sent again.
        lostBody.current = body;
        setLost(true);
        if (!r.aborted) setNote(C.lost);
        return;
      }
      lostBody.current = null;
      setLost(false);
      const why = editRefusalOf(r);
      if (why.kind === 'consent') {
        reloadAi();
        askConsent(() => setConfirming(true));
        return;
      }
      setNote(
        JSON.stringify(r.details).includes('surface_not_found')
          ? C.markFirst
          : why.kind === 'not_set_up'
            ? C.editsNotSetUp
            : why.text,
      );
    }

    async function find() {
      if (finding) return;
      setFinding(true);
      setNote(null);
      const r = await ws.startSegments({ version_id: version!.id, surfaces: true });
      setFinding(false);
      if (!r.ok && !r.aborted)
        setNote(r.status === 404 || r.code === 'AI_DISABLED' ? C.notSetUp : editRefusalOf(r).text);
    }

    async function apply() {
      if (!made || applying) return;
      setApplying(true);
      const r = await ws.restore(made);
      setApplying(false);
      if (r.ok) {
        onCompare(false);
        setApplied(true);
        setNote(null);
      } else if (!r.aborted) setNote(editRefusalOf(r).text);
    }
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

    const canvas = marking ? (
      <MaskEditor
        fileId={version.file_id}
        label={versionName(version)}
        history={history}
        tool={tool === 'tap' ? 'brush' : tool}
        onTool={setTool}
        brush={brush}
        onBrush={setBrush}
        segments={[]}
        segmentRunId={null}
        onToggleSegment={() => undefined}
      />
    ) : null;

    const chosen = draft.picks[surface];
    const colour = chosen && 'colour_hex' in chosen ? chosen.colour_hex : null;
    const seg = surfaceSegment(surface, segments);
    const placed = !!marks[surface] || !!seg;
    const styleRow = styleColours(styleSlug);
    const projectRow = projectColours(p).filter((h) => !styleRow.includes(h));
    const basics = projectRow.length + styleRow.length === 0 ? SURFACE_BASICS : [];
    // One colour is one swatch: what is already in a row above is not shown again as used lately.
    const recentRow = recents.filter((h) => ![...projectRow, ...styleRow, ...basics].includes(h));
    const named = finishesFor(chosen, finishes);
    const finishId = chosen && 'finish' in chosen ? (chosen.finish ?? NONE) : NONE;
    const vastu = p.settings.vastu === 'on' ? (p.vastu?.lines ?? []) : [];

    const place = (
      <View style={s.gap}>
        <WsText variant="small" tone="secondary" testID="surface-place" live>
          {marks[surface]
            ? C.marked
            : seg
              ? C.surfaces[surface]
              : segView === 'ready'
                ? C.notFound
                : segView === 'loading' || finding
                  ? C.finding
                  : segView === 'none' || segView === 'failed'
                    ? C.markFirst
                    : C.notSetUp}
        </WsText>
        {segView === 'none' || segView === 'failed' ? (
          <WsButton
            testID="surface-find"
            label={C.find}
            hint={C.findNote}
            variant="secondary"
            small
            busy={finding}
            disabled={!online}
            onPress={() => withConsent(() => void find())}
          />
        ) : null}
        <WsButton
          testID="surface-mark"
          label={marks[surface] ? C.markAgain : C.mark}
          variant={placed ? 'tertiary' : 'secondary'}
          small
          onPress={() => {
            history.clear();
            setNote(null);
            setMarking(true);
          }}
        />
      </View>
    );

    const surfacesTab = (
      <>
        <WsChips
          testID="surface-chips"
          label={C.surfaces[surface]}
          options={SurfaceLabel.options.map((l) => ({
            value: l,
            label: draft.picks[l] ? `${C.surfaces[l]}, changed` : C.surfaces[l],
          }))}
          value={surface}
          onChange={setSurface}
        />
        {place}
        {vastu.length > 0 ? (
          <WsSection title={C.vastuTitle}>
            {vastu.map((line) => (
              <WsText key={line} variant="small" testID="surface-vastu-line">
                {line}
              </WsText>
            ))}
            <WsText variant="caption" tone="secondary">
              {C.vastuNote}
            </WsText>
          </WsSection>
        ) : null}
        {surface === 'floor' ? (
          <WsSection title={C.material}>
            <WsChips
              testID="surface-floor"
              label={C.material}
              options={[
                { value: NONE, label: C.keep },
                ...SURFACE_FLOORS.map((f) => ({ value: f, label: C.floors[f] })),
              ]}
              value={chosen && 'floor' in chosen ? chosen.floor : NONE}
              onChange={(v) => {
                const f = SURFACE_FLOORS.find((x) => x === v);
                pick(f ? { floor: f } : null);
              }}
            />
          </WsSection>
        ) : (
          <>
            {surface === 'ceiling' ? (
              <WsChips
                testID="surface-ceiling"
                label={C.surfaces.ceiling}
                options={[
                  { value: NONE, label: C.keep },
                  { value: 'lighter', label: C.ceilingLighter },
                ]}
                value={chosen && 'ceiling' in chosen ? 'lighter' : NONE}
                onChange={(v) => pick(v === 'lighter' ? { ceiling: 'lighter' } : null)}
              />
            ) : null}
            <SurfaceSwatches
              testID="surface-project-colours"
              title={C.fromProject}
              colours={projectRow}
              value={colour}
              onPick={pickColour}
            />
            {moodboards ? (
              <MoodboardColours boardId={designMoodboard(p)} online={online}>
                {(title, colours) => (
                  <SurfaceSwatches
                    testID="surface-moodboard-colours"
                    title={title}
                    colours={colours}
                    value={colour}
                    onPick={pickColour}
                  />
                )}
              </MoodboardColours>
            ) : null}
            <SurfaceSwatches
              title={C.fromStyle}
              colours={styleRow}
              value={colour}
              onPick={pickColour}
            />
            <SurfaceSwatches
              title={C.recent}
              colours={recentRow}
              value={colour}
              onPick={pickColour}
            />
            <SurfaceSwatches title={C.basics} colours={basics} value={colour} onPick={pickColour} />
            {surface === 'walls' || surface === 'accent_wall' ? (
              <WsSection title={C.finish}>
                <WsChips
                  testID="surface-finish"
                  label={C.finish}
                  options={[
                    { value: NONE, label: C.keep },
                    ...SURFACE_WALL_FINISHES.map((f) => ({
                      value: f,
                      label: C.walls[f],
                    })),
                  ]}
                  value={chosen && 'wall_finish' in chosen ? chosen.wall_finish : NONE}
                  onChange={(v) => {
                    const f = SURFACE_WALL_FINISHES.find((x) => x === v);
                    pick(f ? { wall_finish: f } : null);
                  }}
                />
              </WsSection>
            ) : null}
          </>
        )}
        {named.length > 0 && chosen ? (
          <WsSection title={C.finishName}>
            <WsChips
              testID="surface-finish-name"
              label={C.finishName}
              options={[
                { value: NONE, label: C.noFinishName },
                ...named.map((f) => ({ value: f.slug, label: f.label })),
              ]}
              value={finishId}
              onChange={(v) => {
                if ('floor' in chosen)
                  pick({ floor: chosen.floor, ...(v !== NONE ? { finish: v } : {}) });
                else if ('wall_finish' in chosen)
                  pick({
                    wall_finish: chosen.wall_finish,
                    ...(v !== NONE ? { finish: v } : {}),
                  });
              }}
            />
          </WsSection>
        ) : null}
        {chosen ? (
          <WsButton
            testID="surface-clear"
            label={`${C.clear}: ${C.surfaces[surface]}`}
            variant="tertiary"
            small
            onPress={() => pick(null)}
          />
        ) : null}
        <WsText variant="caption" tone="secondary">
          {C.paintNote}
        </WsText>
      </>
    );

    const lightTab = (
      <>
        <View style={s.head}>
          <WsText variant="label">{C.tabLight}</WsText>
          <WsTag label={C.early} testID="surface-early" />
        </View>
        <WsText variant="small" tone="secondary">
          {C.earlyNote}
        </WsText>
        <WsSection title={C.timeOfDay}>
          <WsChips<TimeOfDay>
            testID="surface-time"
            label={C.timeOfDay}
            options={TIMES.map((v) => ({ value: v, label: C.times[v] }))}
            value={draft.light.time_of_day}
            onChange={(v) => change(withLight(draft, { time_of_day: v }))}
          />
        </WsSection>
        <WsSection title={C.lampWarmth}>
          <WsChips<LightFixtures>
            testID="surface-lamps"
            label={C.lampWarmth}
            options={LAMPS.map((v) => ({ value: v, label: C.lamps[v] }))}
            value={draft.light.fixtures}
            onChange={(v) => change(withLight(draft, { fixtures: v }))}
          />
        </WsSection>
      </>
    );

    const resultView = edit ? (
      <View style={s.gap} testID="surface-result">
        {(edit.surfaces?.changes ?? []).map((line) => (
          <WsText key={line} variant="body">
            {line}
          </WsText>
        ))}
        <ColourCompare edit={edit} />
        <HonestyLabel kind="ai_concept" />
        {edit.surfaces?.early_light ? (
          <WsText variant="caption" tone="secondary" testID="surface-early-note">
            {`${C.early}. ${C.earlyNote}`}
          </WsText>
        ) : null}
        {applied ? (
          <WsText variant="small" live testID="surface-applied">
            {C.applied}
          </WsText>
        ) : null}
        {applied ? null : (
          <>
            <WsButton
              testID="surface-reset"
              label={C.reset}
              hint={C.resetHint}
              variant="secondary"
              small
              onPress={() => {
                back();
                clearAll();
              }}
            />
            <WsButton
              testID="surface-again"
              label={C.tryAgain}
              variant="tertiary"
              small
              onPress={() => {
                back();
                setWatched(null);
                forget();
                setConfirming(true);
              }}
            />
          </>
        )}
      </View>
    ) : null;

    const showResult = made !== null;
    const settings = () => (
      <View style={s.root} testID="surface-panel">
        <View style={s.head}>
          <WsText variant="title3" header>
            {C.title}
          </WsText>
          <WsButton
            testID="surface-cancel"
            label={applied ? C.close : C.cancel}
            variant="tertiary"
            small
            onPress={() => {
              if (marking) {
                setMarking(false);
                return;
              }
              if (!applied) back();
              close();
            }}
          />
        </View>
        {online ? null : <WsNote testID="surface-offline" title={C.offline} />}
        {note ? <WsNote testID="surface-note" tone="danger" title={note} /> : null}
        {edit && editFailed(edit) ? (
          <WsNote
            testID="surface-failed"
            tone="danger"
            title={edit.use_returned ? C.failed : editFailureLine(edit)}
          />
        ) : null}
        {marking ? (
          <WsText variant="body">{`${C.mark}: ${C.surfaces[surface]}`}</WsText>
        ) : showResult ? (
          resultView
        ) : (
          <>
            <WsText variant="small" tone="secondary">
              {C.intro}
            </WsText>
            <WsSegmented
              label={C.title}
              options={[
                { value: 'surfaces' as const, label: C.tabSurfaces },
                { value: 'light' as const, label: C.tabLight },
              ]}
              value={tab}
              onChange={setTab}
            />
            {tab === 'surfaces' ? surfacesTab : lightTab}
          </>
        )}
      </View>
    );

    const left = editsLeft?.remaining ?? p.edit_uses?.remaining ?? null;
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
                ? limitLine(p.edit_uses?.reset_at ?? null)
                : left !== null && left < uses
                  ? C.notEnough
                  : missing
                    ? `${C.surfaces[missing]}: ${C.markFirst}`
                    : null;
    const cost = `${surfaceUsesLine(uses)}${
      left === null
        ? ''
        : ` ${editsLeft ? PROPOSAL_COPY.editsLeft(left, editsLeft.limit) : PROPOSAL_COPY.left(left)}`
    }`;

    const footer = marking ? (
      <View style={s.footer}>
        <WsButton
          testID="surface-mark-done"
          label={C.markDone}
          disabled={!opsPaint(history.ops)}
          onPress={() => {
            const selection = opsToSelection(history.ops);
            if (!selection || selectionCoversNothing(history.ops, 4 / 3, [])) {
              setNote(C.markFirst);
              return;
            }
            forget();
            setMarks((m) => ({ ...m, [surface]: selection }));
            setMarking(false);
          }}
        />
        <WsButton
          testID="surface-mark-cancel"
          label={C.cancel}
          variant="tertiary"
          small
          onPress={() => setMarking(false)}
        />
      </View>
    ) : showResult ? (
      <View style={s.footer}>
        {applied ? (
          <WsButton testID="surface-close" label={C.close} onPress={close} />
        ) : (
          <WsButton
            testID="surface-apply"
            label={C.apply}
            busy={applying}
            disabled={!online}
            onPress={() => void apply()}
          />
        )}
      </View>
    ) : confirming && !reason ? (
      <View style={s.footer} testID="surface-confirm" accessibilityLiveRegion="polite">
        <WsText variant="label">{C.confirmTitle}</WsText>
        {draftWords(draft, finishName).map((line) => (
          <WsText key={line} variant="small">
            {line}
          </WsText>
        ))}
        <WsText variant="small" testID="surface-cost">
          {cost}
        </WsText>
        <WsText variant="caption" tone="secondary">
          {C.previewNote}
        </WsText>
        <WsButton
          testID="surface-make"
          label={C.confirm}
          onPress={() => withConsent(() => void send())}
        />
        <WsButton
          testID="surface-not-now"
          label={C.notNow}
          variant="tertiary"
          onPress={() => setConfirming(false)}
        />
      </View>
    ) : (
      <View style={s.footer}>
        <WsButton
          testID="surface-preview"
          label={sending || running ? C.previewing : lost ? C.tryAgain : C.preview}
          busy={sending || running}
          disabled={reason !== null}
          hint={reason ?? cost}
          onPress={() => {
            // A lost press was already confirmed; it is the same press, not a new one.
            if (lost) void send();
            else setConfirming(true);
          }}
        />
        <WsText variant="caption" tone="secondary" testID="surface-line">
          {reason ?? cost}
        </WsText>
      </View>
    );

    const overlay =
      running && edit ? (
        <View style={s.panel} accessibilityLiveRegion="polite" testID="surface-stage">
          <WsText variant="body" live>
            {editStageLine(edit)}
          </WsText>
        </View>
      ) : null;

    return { open: true, canvas, overlay, settings, footer };
  }

  return { start, pieces };
}

const s = StyleSheet.create({
  root: { gap: space[16] },
  gap: { gap: space[8] },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: space[8],
  },
  footer: { gap: space[8] },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: space[12] },
  swatch: {
    width: SWATCH,
    height: SWATCH,
    borderRadius: radius.tile,
    borderWidth: size.hairline,
    borderColor: c.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchOn: { borderWidth: 2, borderColor: c.textPrimary },
  check: { borderRadius: radius.tile, padding: space[4], backgroundColor: c.surfaceCard },
  pair: { flexDirection: 'row', gap: space[16] },
  pairItem: { alignItems: 'center', gap: space[4] },
  panel: {
    gap: space[4],
    padding: space[12],
    borderRadius: radius.tile,
    backgroundColor: c.surfaceCard,
    borderWidth: size.hairline,
    borderColor: c.borderSubtle,
  },
});
