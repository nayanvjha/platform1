import {
  ASSIST_AVOID_COLOURS,
  STYLE_SPECS,
  type CanvasImportCandidate,
  type MoodboardAssistBody,
  type MoodboardAssistDirection,
  type MoodboardAssistPreview,
  type MoodboardAssistState,
  type RoomType,
} from '@tatva/contracts';
import { randomUUID } from 'expo-crypto';
import { useEffect, useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { useAiStatus } from '@/lib/ai';
import { ApiError } from '@/lib/api';
import { importsApi } from '@/lib/canvas/imports';
import { assistApi, LOOK_MS } from '@/lib/canvas/moodboard-assist';
import type { useCanvasDoc } from '@/lib/canvas/use-canvas-doc';
import { ROOM_LABEL } from '@/lib/portfolio';
import { color, radius, size, space } from '@/theme';
import { AIConsentSheet } from '../../ai/AIConsentSheet';
import { aiFailureLine, aiStateForError } from '../../ai/copy';
import { UsageMeter } from '../../ai/UsageMeter';
import { useAiConsent } from '../../ai/useAiConsent';
import { Button } from '../../Button';
import { FilterChip } from '../../Display';
import { Banner, Skeleton } from '../../States';
import { Text } from '../../Text';
import { TextField } from '../../TextField';
import { CanvasSheet } from '../CanvasSheet';
import { ASSIST as W } from './assist-copy';
import { Chips, TAP } from './parts';

type Brief = MoodboardAssistBody['brief'];
const MAX_SAVES = 12;
const FIRST_SAVES = 6;
const THUMB = space[80];
const ROOMS = (Object.entries(ROOM_LABEL) as [RoomType, string][]).map(([r, l]) => [r, l] as const);
const STYLES = [
  ['', W.anyStyle] as const,
  ...STYLE_SPECS.map((s) => [s.display_name, s.display_name] as const),
];

interface Props {
  visible: boolean;
  onClose: () => void;
  docId: string;
  canvas: ReturnType<typeof useCanvasDoc>;
  offline: boolean;
  /** The room the moodboard already names, when it does. */
  room?: RoomType;
}

/**
 * MB-08 (`mvx_moodboard_assist`, SCR-26): a short brief and some saves go to Tatva AI as words and
 * colour values, up to three directions come back, and nothing touches the moodboard until the person
 * taps Apply. One use per ask; looking, previewing and applying use nothing. A run goes on without
 * the sheet, and the last one is here again for a day.
 */
export function AssistBoard({ visible, onClose, ...rest }: Props) {
  const ai = useAiStatus();
  const consent = useAiConsent({ status: ai.status, role: 'homeowner', onChanged: ai.reload });
  // The brief outlives the sheet, so reading the consent notice does not empty it.
  const [brief, setBrief] = useState<Brief>({ room: rest.room ?? 'living' });
  if (!visible) return null;
  return (
    <>
      <CanvasSheet visible={!consent.sheet.visible} onClose={onClose} title={W.title}>
        <Body {...rest} {...{ ai, brief, setBrief }} onConsent={consent.openFirstUse} />
      </CanvasSheet>
      <AIConsentSheet {...consent.sheet} />
    </>
  );
}

function Body({
  docId,
  canvas,
  offline,
  ai,
  brief,
  setBrief,
  onConsent,
}: Omit<Props, 'visible' | 'onClose' | 'room'> & {
  ai: ReturnType<typeof useAiStatus>;
  brief: Brief;
  setBrief: (b: Brief) => void;
  onConsent: () => void;
}) {
  const [run, setRun] = useState<MoodboardAssistState | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [lost, setLost] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [limit, setLimit] = useState<{ at: string | null } | null>(null);
  const [saves, setSaves] = useState<CanvasImportCandidate[] | 'failed' | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [preview, setPreview] = useState<number | null>(null);
  const [looks, setLooks] = useState(0);
  // One key for one ask: a second tap or a retry after a dropped answer makes no second run.
  const key = useRef<string | null>(null);
  /** The person chose for themselves: from then on the room no longer changes what is chosen. */
  const touched = useRef(false);
  const choose = (ids: string[]) => {
    touched.current = true;
    setChosen(ids);
  };

  useEffect(() => {
    let live = true;
    void assistApi.latest(docId).then(
      (r) => {
        if (!live) return;
        if (r.run) {
          setRun(r.run);
          setBrief(r.run.brief);
        }
        setLoading(false);
      },
      () => live && setLoading(false),
    );
    return () => {
      live = false;
    };
  }, [docId, setBrief]);

  // FR-1: the newest saves of the project's room are chosen first, so another room asks again.
  const { room } = brief;
  useEffect(() => {
    if (loading || touched.current) return;
    let live = true;
    void importsApi.candidates(docId, 'boards', '', room).then(
      (r) => {
        if (!live || touched.current) return;
        setSaves(r.data);
        setChosen(r.data.slice(0, FIRST_SAVES).map((c) => c.id));
      },
      () => live && setSaves((s) => s ?? 'failed'),
    );
    return () => {
      live = false;
    };
  }, [docId, room, loading]);

  const working = run?.status === 'working';
  const runId = run?.run_id;
  useEffect(() => {
    if (!working || !runId || offline || lost) return;
    let live = true;
    const t = setTimeout(() => {
      void assistApi.state(docId, runId).then(
        (r) => {
          if (!live) return;
          setRun(r);
          setLooks((n) => n + 1);
          if (r.status !== 'working') ai.reload();
        },
        () => live && setLost(true),
      );
    }, LOOK_MS);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // `ai.reload` is stable; `looks` starts the next wait.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [working, runId, offline, lost, looks, docId]);

  const cap = ai.status?.capabilities.moodboard;
  const reached = limit ?? (cap?.remaining === 0 ? { at: cap.reset_at ?? null } : null);
  const needsConsent = ai.status?.consent.required === true;

  const ask = async (b: Brief) => {
    if (starting) return;
    setStarting(true);
    setError(null);
    setPreview(null);
    key.current ??= randomUUID();
    try {
      const { run_id } = await assistApi.start(
        docId,
        { brief: b, save_item_ids: chosen },
        key.current,
      );
      key.current = null;
      setBrief(b);
      setLost(false);
      setEditing(false);
      setRun({
        run_id,
        brief: b,
        status: 'working',
        message: 'Reading your saves',
        notice: W.notice as MoodboardAssistState['notice'],
        directions: [],
        applied_direction: null,
      });
    } catch (e) {
      // A refusal is an answer, so the next ask is a new one; no answer keeps the key.
      if (e instanceof ApiError) key.current = null;
      const s = aiStateForError(e);
      if (s?.state === 'limit_reached') setLimit({ at: s.resetAt });
      else if (e instanceof ApiError && e.code === 'AI_CONSENT_REQUIRED') onConsent();
      else setError(aiFailureLine(e) ?? W.notStarted);
    } finally {
      setStarting(false);
    }
  };

  if (loading) return <Skeleton preset="row" />;
  const done = run?.status === 'done' && !editing;
  const brokenRun = !editing && (run?.status === 'failed' || run?.status === 'blocked');
  return (
    <View style={styles.body} testID="assist-board">
      <Text variant="small" tone="secondary">
        {W.notice}
      </Text>
      {offline ? <Banner tone="warning" title={W.offline} /> : null}
      {error ? <Banner tone="danger" title={error} /> : null}
      {reached ? (
        <Banner tone="warning" title={W.limit(reached.at)} />
      ) : (
        <UsageMeter status={cap} />
      )}
      {working && !editing ? (
        lost ? (
          <>
            <Banner tone="warning" title={W.lost} />
            <Button
              label={W.check}
              variant="secondary"
              disabled={offline}
              onPress={() => setLost(false)}
            />
          </>
        ) : (
          <View accessibilityLiveRegion="polite" style={styles.body} testID="assist-working">
            <Text variant="title3">{W.working}</Text>
            <Text variant="body" tone="secondary">
              {run.message}
            </Text>
            <Skeleton preset="row" />
          </View>
        )
      ) : done && preview !== null && run.directions[preview] ? (
        <Preview
          key={preview}
          {...{ docId, canvas, offline }}
          run={run}
          direction={preview}
          onApplied={() => setRun({ ...run, applied_direction: preview })}
          onDiscard={() => setPreview(null)}
        />
      ) : done ? (
        <>
          <Text variant="small" tone="secondary">
            {W.recent}
          </Text>
          {run.directions.map((d, i) => (
            <Direction
              key={d.name}
              d={d}
              applied={run.applied_direction === i}
              offline={offline}
              more={!offline && !reached && !starting}
              onPreview={() => setPreview(i)}
              onMore={() =>
                void ask({
                  ...brief,
                  note: [`More like ${d.name}.`, brief.note?.replace(/^More like [^.]*\. ?/, '')]
                    .filter(Boolean)
                    .join(' ')
                    .slice(0, 200),
                })
              }
            />
          ))}
          <Button label={W.again} variant="secondary" onPress={() => setEditing(true)} />
        </>
      ) : (
        <>
          {brokenRun ? <Banner tone="danger" title={run.message} /> : null}
          <Form {...{ brief, setBrief, saves, chosen }} setChosen={choose} />
          {needsConsent ? (
            <>
              <Banner tone="neutral" title={W.consentTitle} message={W.consentBody} />
              <Button label={W.consent} disabled={offline} onPress={onConsent} />
            </>
          ) : cap && !cap.enabled ? (
            <Banner tone="neutral" title={W.off} />
          ) : (
            <>
              <Button
                label={brokenRun ? W.retry : W.suggest}
                loading={starting}
                loadingLabel={W.working}
                disabled={offline || !!reached || !canvas.canEdit}
                onPress={() => void ask(brief)}
                testID="assist-suggest"
              />
              <Text variant="caption" tone="secondary">
                {W.oneUse}
              </Text>
            </>
          )}
        </>
      )}
    </View>
  );
}

function Form({
  brief,
  setBrief,
  saves,
  chosen,
  setChosen,
}: {
  brief: Brief;
  setBrief: (b: Brief) => void;
  saves: CanvasImportCandidate[] | 'failed' | null;
  chosen: string[];
  setChosen: (ids: string[]) => void;
}) {
  const avoid = brief.avoid_colours ?? [];
  return (
    <>
      <Text variant="label">{W.room}</Text>
      <Chips
        items={ROOMS}
        value={brief.room}
        onChange={(room) => setBrief({ ...brief, room })}
        label={W.room}
      />
      <Text variant="label">{W.style}</Text>
      <Chips
        items={STYLES}
        value={brief.style ?? ''}
        onChange={(style) => setBrief({ ...brief, style: style || undefined })}
        label={W.style}
      />
      <Text variant="label">{W.avoid}</Text>
      <View style={styles.wrap}>
        {ASSIST_AVOID_COLOURS.map((c) => {
          const on = avoid.includes(c.hex);
          return (
            <FilterChip
              key={c.hex}
              label={c.name}
              selected={on}
              onPress={() => {
                const next = on ? avoid.filter((h) => h !== c.hex) : [...avoid, c.hex].slice(-5);
                setBrief({ ...brief, avoid_colours: next.length ? next : undefined });
              }}
            />
          );
        })}
      </View>
      <TextField
        label={W.note}
        value={brief.note ?? ''}
        placeholder={W.noteHint}
        maxLength={200}
        onChangeText={(note) => setBrief({ ...brief, note: note || undefined })}
      />
      <Text variant="label">{W.saves}</Text>
      {saves === null ? (
        <Skeleton preset="row" />
      ) : saves === 'failed' ? (
        <Text variant="small" tone="secondary">
          {W.savesFailed}
        </Text>
      ) : (
        <>
          {saves.length < 4 ? (
            <Text variant="small" tone="secondary">
              {W.fewSaves}
            </Text>
          ) : (
            <Text variant="caption" tone="secondary" accessibilityLiveRegion="polite">
              {W.picked(chosen.length)}
              {chosen.length >= MAX_SAVES ? `. ${W.full}` : ''}
            </Text>
          )}
          <View style={styles.wrap}>
            {saves.slice(0, 24).map((c) => {
              const on = chosen.includes(c.id);
              return (
                <Pressable
                  key={c.id}
                  accessibilityRole="checkbox"
                  accessibilityLabel={c.title}
                  accessibilityState={{
                    checked: on,
                    disabled: !on && chosen.length >= MAX_SAVES,
                  }}
                  disabled={!on && chosen.length >= MAX_SAVES}
                  onPress={() =>
                    setChosen(on ? chosen.filter((x) => x !== c.id) : [...chosen, c.id])
                  }
                  style={[styles.save, on && styles.on]}
                >
                  {c.hex ? <View style={[styles.fill, { backgroundColor: c.hex }]} /> : null}
                  <Text variant="caption" numberOfLines={3} style={styles.saveName}>
                    {on ? `✓ ${c.title}` : c.title}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </>
      )}
    </>
  );
}

function Strip({ d }: { d: MoodboardAssistDirection }) {
  return (
    <View style={styles.strip}>
      {d.palette.map((c) => (
        // The direction's own colours, drawn as they are; their names are said with the card.
        <View key={c.hex} style={[styles.colour, { backgroundColor: c.hex }]} />
      ))}
    </View>
  );
}

function Direction({
  d,
  applied,
  offline,
  more,
  onPreview,
  onMore,
}: {
  d: MoodboardAssistDirection;
  applied: boolean;
  offline: boolean;
  more: boolean;
  onPreview: () => void;
  onMore: () => void;
}) {
  const n = d.picks.saves.length + d.picks.products.length;
  return (
    <View style={styles.card} testID="assist-direction">
      <View
        accessible
        accessibilityLabel={`${W.card(
          d.name,
          d.palette.map((c) => c.name),
          n,
        )}. ${d.why}${applied ? ` ${W.appliedMark}.` : ''}`}
        style={styles.body}
      >
        <Text variant="title3">{d.name}</Text>
        <Strip d={d} />
        <Text variant="small">
          {[...d.materials.slice(0, 3), ...d.furniture.slice(0, 3)].join(', ')}
        </Text>
        <Text variant="small" tone="secondary">
          {d.why} {W.items(n)}.
        </Text>
        {applied ? <Text variant="label">{W.appliedMark}</Text> : null}
      </View>
      <View style={styles.wrap}>
        <Button
          label={W.preview}
          size="md"
          fullWidth={false}
          disabled={offline}
          accessibilityLabel={`${W.preview} ${d.name}`}
          onPress={onPreview}
        />
        <Button
          label={W.more}
          size="md"
          variant="tertiary"
          fullWidth={false}
          disabled={!more}
          accessibilityLabel={`${W.more}, ${d.name}. ${W.oneUse}`}
          onPress={onMore}
        />
      </View>
      <Text variant="caption" tone="secondary">
        {W.more}: {W.oneUse.toLowerCase()}
      </Text>
    </View>
  );
}

/** The direction as it would sit on the moodboard, drawn small. Only Apply writes anything. */
function Preview({
  docId,
  canvas,
  offline,
  run,
  direction,
  onApplied,
  onDiscard,
}: {
  docId: string;
  canvas: ReturnType<typeof useCanvasDoc>;
  offline: boolean;
  run: MoodboardAssistState;
  direction: number;
  onApplied: () => void;
  onDiscard: () => void;
}) {
  const d = run.directions[direction]!;
  const [got, setGot] = useState<MoodboardAssistPreview | 'failed' | null>(null);
  const [tries, setTries] = useState(0);
  const [wide, setWide] = useState(0);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ tone: 'success' | 'danger'; words: string } | null>(null);
  const key = useRef(randomUUID());
  useEffect(() => {
    let live = true;
    void assistApi.preview(docId, run.run_id, direction).then(
      (r) => live && setGot(r),
      () => live && setGot('failed'),
    );
    return () => {
      live = false;
    };
  }, [docId, run.run_id, direction, tries]);
  const apply = async () => {
    const doc = canvas.doc;
    if (!doc) return;
    // The server lays the picks on what it holds, so what is here has to be there first.
    if (doc.pending.length || doc.sending.length)
      return setSaid({ tone: 'danger', words: W.saveFirst });
    setBusy(true);
    setSaid(null);
    try {
      const made = await assistApi.apply(docId, run.run_id, direction, doc.version, key.current);
      canvas.filled([], made);
      setSaid({ tone: 'success', words: W.applied });
      onApplied();
    } catch (e) {
      if (e instanceof ApiError) key.current = randomUUID();
      setSaid({ tone: 'danger', words: W.applyFailed });
    } finally {
      setBusy(false);
    }
  };
  const items = got && got !== 'failed' ? got.items : [];
  const w = Math.max(1, ...items.map((i) => i.x + i.w));
  const h = Math.max(1, ...items.map((i) => i.y + i.h));
  const k = wide / w;
  const applied = said?.tone === 'success';
  return (
    <View style={styles.body} testID="assist-preview">
      <Text variant="title3" accessibilityRole="header">
        {d.name}
      </Text>
      {said ? <Banner tone={said.tone} title={said.words} /> : null}
      {got === null ? (
        <Skeleton preset="row" />
      ) : got === 'failed' ? (
        <>
          <Banner tone="danger" title={W.previewFailed} />
          <Button
            label={W.retry}
            variant="secondary"
            disabled={offline}
            onPress={() => {
              setGot(null);
              setTries((n) => n + 1);
            }}
          />
        </>
      ) : (
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel={items.map((i) => i.name).join(', ')}
          onLayout={(e) => setWide(e.nativeEvent.layout.width)}
          style={[styles.stage, { height: Math.ceil(h * k) }]}
        >
          {items.map((i, n) => (
            <View
              key={n}
              style={[
                styles.item,
                { left: i.x * k, top: i.y * k, width: i.w * k, height: i.h * k },
                i.hex ? { backgroundColor: i.hex } : null,
              ]}
            >
              {i.picture_url ? (
                <Image source={{ uri: i.picture_url }} style={styles.fill} resizeMode="cover" />
              ) : i.hex ? null : (
                <Text variant="caption" numberOfLines={3}>
                  {i.name}
                </Text>
              )}
            </View>
          ))}
        </View>
      )}
      {applied ? (
        <Button
          label={W.undo}
          variant="secondary"
          disabled={!canvas.fillUndoable}
          onPress={() => {
            canvas.undo();
            onDiscard();
          }}
        />
      ) : (
        <>
          <Text variant="small" tone="secondary">
            {W.previewNote}
          </Text>
          <Button
            label={W.apply}
            loading={busy}
            loadingLabel={W.applying}
            disabled={offline || !items.length || !canvas.canEdit}
            onPress={() => void apply()}
          />
          <Button label={W.discard} variant="tertiary" disabled={busy} onPress={onDiscard} />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: space[12] },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  card: {
    gap: space[12],
    padding: space[16],
    borderRadius: radius.card,
    borderWidth: size.hairline,
    borderColor: color.borderDefault,
    backgroundColor: color.surfaceRaised,
  },
  strip: { flexDirection: 'row', height: space[32], borderRadius: radius.ctl, overflow: 'hidden' },
  colour: { flex: 1 },
  save: {
    width: THUMB,
    minHeight: TAP,
    height: THUMB + space[24],
    borderWidth: 2,
    borderColor: 'transparent',
    borderRadius: radius.ctl,
    overflow: 'hidden',
  },
  on: { borderColor: color.selectedBg },
  saveName: { padding: space[4] },
  fill: { flex: 1 },
  stage: { overflow: 'hidden', backgroundColor: color.bgSubtle, borderRadius: radius.ctl },
  item: {
    position: 'absolute',
    overflow: 'hidden',
    backgroundColor: color.surfaceRaised,
    borderRadius: radius.ctl,
  },
});
