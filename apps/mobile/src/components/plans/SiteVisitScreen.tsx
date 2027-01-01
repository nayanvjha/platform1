import type { SiteVisitDetail } from '@tatva/contracts';
import { SITE_BASIS_WORDS, SITE_MEASURE_GUIDANCE, SITE_OPEN_WALL_WORDS } from '@tatva/design';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, Switch, View } from 'react-native';
import { Button } from '@/components/Button';
import { FilterChip } from '@/components/Display';
import { PushedScreen } from '@/components/PushedScreen';
import { Banner, ErrorState, Skeleton, useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { ApiError } from '@/lib/api';
import { pickRoomPhoto } from '@/lib/room-photo';
import {
  differenceOf,
  differenceWords,
  olderReading,
  progressWords,
  readLength,
  roomFor,
  sendBlocker,
  siteVisitApi,
  type VisitDraft,
  visitDrafts,
} from '@/lib/site-visit';
import { uploadFile } from '@/lib/upload';
import { color, radius, space } from '@/theme';
import { SiteWallSketch } from './SiteWallSketch';

/**
 * BF-141 running DS-055 item 3 and BF-141 item 7: the professional records a site visit for one
 * plan version. One wall at a time: the drawn length greyed beside a large number field (mm, or
 * feet and inches), at least one photo, an optional note, then "Next wall". The difference shows
 * after entry, in the warning colour when outside the tolerance. Drafts stay on the phone until
 * sent; a failed photo keeps the measurement and offers "Try the photo again". Phone checks are the
 * founder's walks on the iPhone (TestFlight) and the low-end Android phone, never a simulator.
 */
export const SITE_VISIT_COPY = {
  loading: 'Opening the visit',
  keptReading: (mm: number) =>
    `Kept: ${mm.toLocaleString('en-IN')} mm. Type a new length to change it.`,
  offline:
    'You are offline. Your measurements stay on this phone. Press Send now and they go when you are connected.',
  queuedTitle: 'Waiting to send',
  queuedBody:
    'Your measurements are on this phone. They go by themselves when you are connected and this visit is open.',
  notYet: 'Do not send yet',
  photoAgain: 'Try the photo again',
  photoRemove: 'Remove the photo',
  sentTitle: 'Measurements sent',
  sentBody: (owner: string) => `${owner} can see them on the plan. They can no longer be changed.`,
  back: 'Back to the plan list',
} as const;

/**
 * Why the measurements were not sent, in the words of that refusal. Only a call that never reached
 * Tatva speaks of signal: a refusal would be refused again however good the signal is.
 */
export function notSentWords(e: unknown, owner: string): string {
  if (!(e instanceof ApiError))
    return 'Not sent: your measurements stay on this phone. Try again when you have signal.';
  switch (e.code) {
    case 'PLAN_SITE_VERSION_STALE':
      return `Not sent: the plan has changed since this visit was asked for. Ask ${owner} for a visit to the new version. Your measurements stay on this phone.`;
    case 'PLAN_SITE_NOT_ELIGIBLE':
      return 'Not sent: Tatva takes measurements only from a professional who is verified and has reviewed this plan. Your measurements stay on this phone.';
    case 'PLAN_SITE_EXPIRED':
      return 'Not sent: this visit request has expired. Your measurements stay on this phone.';
    case 'PLAN_SITE_STATE':
    case 'NOT_FOUND':
      return 'Not sent: this visit is no longer open. Your measurements stay on this phone.';
    case 'PLAN_SITE_MEASUREMENT_INVALID':
      return 'Not sent: a length or a photo was not accepted. Check each wall, then send again.';
    case 'BLOCKED_TEXT':
      return 'Not sent: a note has words we do not allow. Change the note, then send again.';
    default:
      return 'Not sent: something went wrong on our side. Your measurements stay on this phone. Try again in a few minutes.';
  }
}

type PhotoState = 'uploading' | 'sent' | 'failed';

/** Does its work once, when it is first on the page: the page shows it when the work is due. */
function Once({ run }: { run: () => void }) {
  useEffect(() => {
    run();
    // Only when it appears; a page drawn again is not a new reason.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

type WallReading = VisitDraft[string];
const blank = (id: string): WallReading => ({
  element_id: id,
  measured_mm: null,
  note: '',
  photo_file_ids: [],
  pending: [],
});

/** The wall without a photo that is no longer waiting. */
function without(w: WallReading, uri: string): WallReading {
  const { [uri]: _gone, ...sizes } = w.sizes ?? {};
  return { ...w, pending: w.pending.filter((p) => p !== uri), sizes };
}

export function SiteVisitScreen({ visitId }: { visitId: string }) {
  const [detail, setDetail] = useState<SiteVisitDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<VisitDraft>({});
  const kept = useRef<VisitDraft>({});
  const [index, setIndex] = useState(0);
  const [text, setText] = useState('');
  const [feet, setFeet] = useState(false);
  const [photoState, setPhotoState] = useState<Record<string, PhotoState>>({});
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  /** The server's count after Send; a visit opened again says so by its status. */
  const [sent, setSent] = useState<string | null>(null);
  /** The room chip picked for a wall an older app read: used once the wall is measured again. */
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [top, setTop] = useState(0);
  /** Send was pressed with no connection: it goes by itself when there is one. */
  const [queued, setQueued] = useState(false);
  /** A queued send that found no signal waits for the next connection, so it never repeats itself. */
  const [held, setHeld] = useState(false);
  const offline = useOffline();

  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const d = await siteVisitApi.detail(visitId);
        const saved = await visitDrafts.read(visitId);
        const merged: VisitDraft = { ...saved };
        for (const m of d.measurements)
          merged[m.element_id] ??= {
            element_id: m.element_id,
            measured_mm: m.measured_mm,
            note: m.note ?? '',
            photo_file_ids: m.photo_file_ids,
            pending: [],
            ...(m.room_id ? { room_id: m.room_id } : {}),
          };
        if (!live) return;
        setError(null);
        kept.current = merged;
        setDraft(merged);
        // A length typed and not kept yet is put back, on its own wall.
        const at = d.walls.findIndex((w) => merged[w.wall_id]?.typing);
        const typing = at < 0 ? undefined : merged[d.walls[at]!.wall_id]!.typing;
        if (typing) {
          setIndex(at);
          setText(typing.text);
          setFeet(typing.feet);
        }
        setQueued(visitDrafts.queued(visitId));
        setDetail(d);
      } catch (e) {
        if (!live) return;
        setError(
          e instanceof ApiError && e.status === 410
            ? 'This visit request has expired. Your notes stay on this phone.'
            : e instanceof ApiError && e.status === 404
              ? 'Site visits are not switched on yet.'
              : 'The visit could not be opened. Check your connection and try again.',
        );
      }
    })();
    return () => {
      live = false;
    };
  }, [visitId, attempt]);

  // One wall at a time, on what is kept now: a photo that finishes late must not undo a reading
  // entered while it was on its way.
  const queue = (on: boolean) => {
    setQueued(on);
    visitDrafts.queue(visitId, on);
  };
  const store = (id: string, change: (w: WallReading) => WallReading) => {
    const next = { ...kept.current, [id]: change(kept.current[id] ?? blank(id)) };
    kept.current = next;
    setDraft(next);
    visitDrafts.write(visitId, next);
  };
  // A change by the person takes back a send that is waiting: they press Send again when done.
  const update: typeof store = (id, change) => {
    if (queued) queue(false);
    store(id, change);
  };

  if (error)
    return (
      <ErrorState title="Site visit" message={error} onRetry={() => setAttempt((a) => a + 1)} />
    );
  if (!detail)
    return (
      <PushedScreen title="Site visit">
        {/* Its own key: Android kept this label on the view the loaded visit was drawn in. */}
        <View
          key="loading"
          accessible
          accessibilityLabel={SITE_VISIT_COPY.loading}
          testID="site-visit-loading"
        >
          <Skeleton preset="image" />
          <Skeleton />
        </View>
      </PushedScreen>
    );
  if (sent !== null || detail.visit.status === 'submitted')
    return (
      <PushedScreen title={`Site visit: ${detail.plan_title}`} topOn={top + 1}>
        <View accessibilityLiveRegion="polite" testID="site-visit-sent">
          <Banner
            tone="success"
            title={SITE_VISIT_COPY.sentTitle}
            message={[sent, SITE_VISIT_COPY.sentBody(detail.owner_first_name)]
              .filter(Boolean)
              .join(' ')}
          />
        </View>
        {detail.walls.map((w, i) => {
          const r = draft[w.wall_id];
          return r && r.measured_mm !== null ? (
            <Text key={w.wall_id}>
              {`Wall ${i + 1}${w.rooms.length ? `, ${w.rooms.join(' and ')}` : ''}: ${r.measured_mm.toLocaleString('en-IN')} mm`}
            </Text>
          ) : null;
        })}
        <Button label={SITE_VISIT_COPY.back} variant="secondary" onPress={() => router.back()} />
      </PushedScreen>
    );
  const walls = detail.walls;
  const wall = walls[Math.min(index, walls.length - 1)]!;
  const entry = draft[wall.wall_id] ?? blank(wall.wall_id);
  // PS-03 (FR-1, FR-3, FR-8, FR-9): with a server that reads the basis, a wall on a closed room is
  // read inside face from the room chip picked; an open wall is centre to centre or skipped.
  const supported = detail.measurement_basis_supported === true;
  const typed = readLength(text, feet);
  const older = supported && typed === null && olderReading(wall, entry);
  const chip = supported ? roomFor(wall, picked[wall.wall_id] ?? entry.room_id) : null;
  const room = older ? null : chip;
  const drawnMm = room ? room.inside_mm : wall.drawn_mm;
  const measured = typed ?? entry.measured_mm;
  const diff =
    measured !== null ? differenceOf(drawnMm, measured, detail.limits.tolerance_mm) : null;
  // What is typed counts at once: it is sent with the rest without pressing Next wall first.
  const read = ({ typing: _typing, ...w }: WallReading): WallReading =>
    typed === null ? w : { ...w, measured_mm: typed, room_id: room?.room_id ?? null };
  const type = (value: string, inFeet: boolean) => {
    setText(value);
    setFeet(inFeet);
    if (value || entry.typing)
      update(wall.wall_id, ({ typing: _typing, ...w }) =>
        value ? { ...w, typing: { text: value, feet: inFeet } } : w,
      );
  };
  const live = typed === null ? draft : { ...draft, [wall.wall_id]: read(entry) };
  const last = index >= walls.length - 1;
  const blocker = sendBlocker(live, detail.limits.photos_min_per_wall, offline);
  /** Photos taken without a connection, or left when the app was closed. */
  const waiting = Object.values(draft).flatMap((w) =>
    w.pending.filter((uri) => !photoState[uri]).map((uri) => ({ id: w.element_id, uri })),
  );

  const addPhoto = async () => {
    const picked = await pickRoomPhoto('camera');
    if (!picked || picked === 'denied') return;
    const { uri, width, height } = picked;
    // Without a connection it waits; the page sends it when the connection returns.
    if (!offline) setPhotoState((s) => ({ ...s, [uri]: 'uploading' }));
    update(wall.wall_id, (w) => ({
      ...w,
      pending: [...w.pending, uri],
      sizes: { ...w.sizes, [uri]: { width, height } },
    }));
    if (!offline) await upload(wall.wall_id, uri);
  };

  const upload = async (id: string, uri: string) => {
    setPhotoState((s) => ({ ...s, [uri]: 'uploading' }));
    try {
      const size = kept.current[id]?.sizes?.[uri] ?? { width: 0, height: 0 };
      const up = await uploadFile({ uri, ...size }, 'site_photo');
      setPhotoState((s) => ({ ...s, [uri]: 'sent' }));
      store(id, (w) => ({
        ...without(w, uri),
        photo_file_ids: [...w.photo_file_ids, up.fileId],
      }));
    } catch {
      setPhotoState((s) => ({ ...s, [uri]: 'failed' }));
    }
  };

  const uploadWaiting = async () => {
    setPhotoState((s) => ({
      ...s,
      ...Object.fromEntries(waiting.map(({ uri }) => [uri, 'uploading' as const])),
    }));
    for (const { id, uri } of waiting) await upload(id, uri);
  };

  /** Offline again: what did not go waits for the next connection. */
  const waitAgain = () => {
    setHeld(false);
    setPhotoState((s) => Object.fromEntries(Object.entries(s).filter(([, v]) => v !== 'failed')));
  };

  const next = () => {
    if (typed !== null || entry.typing) update(wall.wall_id, read);
    setText('');
    if (last) return;
    setIndex(index + 1);
    // The next wall is read from its name and sketch, not from where this one was left.
    setTop((n) => n + 1);
  };

  const send = async () => {
    setSaid(null);
    if (typed !== null) {
      store(wall.wall_id, read);
      setText('');
    }
    if (offline) return queue(true);
    setBusy(true);
    try {
      await siteVisitApi.save(visitId, kept.current, supported);
      const done = await siteVisitApi.submit(visitId);
      visitDrafts.clear(visitId);
      setSent(
        `${done.verified_count} wall${done.verified_count === 1 ? '' : 's'} matched, ${done.outside_count} outside the tolerance.`,
      );
    } catch (e) {
      // Refused, it would be refused again; without signal it still waits.
      if (e instanceof ApiError) queue(false);
      else setHeld(true);
      setSaid(notSentWords(e, detail.owner_first_name));
    } finally {
      setBusy(false);
    }
  };

  return (
    <PushedScreen
      title={`Site visit: ${detail.plan_title}`}
      topOn={top}
      footer={
        <View style={styles.send}>
          {said ? (
            <View accessibilityLiveRegion="polite">
              <Banner tone="warning" title={said} />
            </View>
          ) : null}
          {queued ? (
            <View accessibilityLiveRegion="polite" testID="site-visit-queued">
              <Banner
                tone="info"
                title={SITE_VISIT_COPY.queuedTitle}
                message={SITE_VISIT_COPY.queuedBody}
                action={
                  <Button
                    label={SITE_VISIT_COPY.notYet}
                    variant="tertiary"
                    disabled={busy}
                    onPress={() => queue(false)}
                  />
                }
              />
            </View>
          ) : offline ? (
            <Text variant="small" tone="secondary">
              {SITE_VISIT_COPY.offline}
            </Text>
          ) : null}
          {offline && (held || Object.values(photoState).includes('failed')) ? (
            <Once run={waitAgain} />
          ) : null}
          {!offline && waiting.length ? <Once run={() => void uploadWaiting()} /> : null}
          {queued && !offline && !held && !busy && !blocker ? (
            <Once run={() => void send()} />
          ) : null}
          <Button
            label={busy ? 'Sending' : 'Send the measurements'}
            onPress={() => void send()}
            disabled={Boolean(blocker) || busy || (queued && offline)}
            {...(blocker ? { reason: blocker } : {})}
          />
        </View>
      }
    >
      <Text variant="caption" tone="secondary">
        Version {detail.visit.version}, asked by {detail.owner_first_name}.{' '}
        {progressWords(live, walls.length)}
      </Text>
      <Text variant="title3">
        Wall {index + 1} of {walls.length}
        {wall.rooms.length ? `: ${wall.rooms.join(' and ')}` : ''}
      </Text>
      <SiteWallSketch walls={walls} wall={wall} />
      {supported ? (
        <Text testID="site-visit-guidance">
          {wall.open_wall ? SITE_OPEN_WALL_WORDS : SITE_MEASURE_GUIDANCE}
        </Text>
      ) : null}
      {supported && (wall.room_options?.length ?? 0) > 1 ? (
        <View
          style={styles.chips}
          accessibilityRole="radiogroup"
          accessibilityLabel="Measured from"
        >
          {wall.room_options!.map((o) => (
            <FilterChip
              key={o.room_id}
              label={o.name}
              single
              selected={chip?.room_id === o.room_id}
              onPress={() => {
                setPicked((p) => ({ ...p, [wall.wall_id]: o.room_id }));
                // An older reading was not taken from this room: it stays as read.
                if (!olderReading(wall, entry))
                  update(wall.wall_id, (w) => ({ ...w, room_id: o.room_id }));
              }}
              testID={`site-visit-room-${o.room_id}`}
            />
          ))}
        </View>
      ) : null}
      <Text tone="secondary">
        Drawn: {drawnMm.toLocaleString('en-IN')} mm
        {room
          ? `, inside to inside from ${room.name}`
          : older
            ? `, ${SITE_BASIS_WORDS.centre_line_legacy}`
            : supported
              ? ', centre to centre'
              : ''}
      </Text>
      <View style={styles.row}>
        <Text>Use feet and inches</Text>
        <Switch
          value={feet}
          onValueChange={(on) => type(text, on)}
          accessibilityLabel="Use feet and inches"
        />
      </View>
      <TextField
        label={feet ? 'Measured length (feet and inches)' : 'Measured length (mm)'}
        keyboardType={feet ? 'default' : 'number-pad'}
        value={text}
        onChangeText={(value) => type(value, feet)}
        {...(entry.measured_mm !== null && typed === null
          ? { helper: SITE_VISIT_COPY.keptReading(entry.measured_mm) }
          : {})}
      />
      {diff ? (
        <Text
          style={diff.outside ? { color: color.warningText } : undefined}
          accessibilityLiveRegion="polite"
        >
          {supported && measured !== null
            ? differenceWords(drawnMm, measured, detail.limits.tolerance_mm, room !== null, older)
            : `Difference: ${diff.diff > 0 ? '+' : ''}${diff.diff} mm${diff.outside ? ', outside the tolerance' : ''}`}
        </Text>
      ) : null}
      <View style={styles.photos}>
        {entry.photo_file_ids.map((id) => (
          <Text key={id} variant="caption">
            Photo sent
          </Text>
        ))}
        {entry.pending.map((uri) => (
          <View key={uri} style={styles.photo}>
            <Image source={{ uri }} style={styles.thumb} accessibilityIgnoresInvertColors />
            <Text variant="caption">
              {photoState[uri] === 'failed'
                ? 'Not sent'
                : photoState[uri] === 'uploading'
                  ? 'Uploading'
                  : 'Waiting'}
            </Text>
            {photoState[uri] === 'failed' ? (
              <>
                <Pressable
                  accessibilityRole="button"
                  style={styles.target}
                  onPress={() => void upload(wall.wall_id, uri)}
                >
                  <Text>{SITE_VISIT_COPY.photoAgain}</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  style={styles.target}
                  onPress={() => update(wall.wall_id, (w) => without(w, uri))}
                >
                  <Text>{SITE_VISIT_COPY.photoRemove}</Text>
                </Pressable>
              </>
            ) : null}
          </View>
        ))}
      </View>
      <Button label="Add a photo" variant="secondary" onPress={() => void addPhoto()} />
      <TextField
        label="Note"
        optional
        maxLength={300}
        value={entry.note}
        onChangeText={(note) => update(wall.wall_id, (w) => ({ ...w, note }))}
      />
      <Button label={last ? 'Keep this wall' : 'Next wall'} variant="secondary" onPress={next} />
      <Button label={SITE_VISIT_COPY.back} variant="tertiary" onPress={() => router.back()} />
    </PushedScreen>
  );
}

const styles = StyleSheet.create({
  send: { gap: space[8] },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  photos: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  photo: { alignItems: 'center', gap: space[4] },
  thumb: { width: 64, height: 64, borderRadius: radius.tile },
  target: { minHeight: 48, justifyContent: 'center' },
});
