import type { CaptureKind, CaptureMeasurement, SiteCaptureRoom } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { formatDay } from '@/lib/dates';
import { useLoad } from '@/lib/design';
import { pickRoomPhoto } from '@/lib/room-photo';
import { mm, photoUri, siteCaptureApi } from '@/lib/site-capture';
import { uploadFile, type PickedImage, type PreparedImage } from '@/lib/upload';
import { usePolling } from '@/lib/use-polling';
import { color, radius, size, space } from '@/theme';
import { Button } from '../Button';
import { UploadTile, type GridPhoto } from '../ImageGrid';
import { BottomSheet } from '../Overlays';
import { PushedScreen } from '../PushedScreen';
import { Banner, Skeleton, useOffline } from '../States';
import { Text } from '../Text';
import { TextField } from '../TextField';
import { roomWord } from '@/lib/requirement-words';
import { CAPTURE, KIND_LABEL } from './capture-copy';
import { MeasurementSheet } from './MeasurementSheet';
import { NoSizeChip, StateChip } from './StateChip';

/** A transfer slower than this shows "Slow connection. Still uploading." (the portfolio rule). */
export const SLOW_AFTER_MS = 30_000;
/** How often a photo still being scanned is looked at again, and how many times before giving up. */
export const CHECK_EVERY_MS = 3_000;
const CHECKS = 40;

interface Upload {
  key: string;
  uri: string;
  phase: 'preparing' | 'uploading' | 'checking' | 'failed';
  progress: number;
  picked: PickedImage;
  prepared?: PreparedImage;
  fileId?: string;
  slow: boolean;
}

/** Whether `e` is the server's "this room is full" answer. */
const isLimit = (e: unknown) => e instanceof ApiError && e.code === 'LIMIT_REACHED';

/**
 * Design parity P2.10, screens 108 (room capture), 109 (via `MeasurementSheet`) and 110 (uploading
 * and a slow connection). Reads `GET /plans/{id}/site-capture/rooms/{roomId}`.
 *
 * Photos: each is uploaded as the person's own `site_photo` file (`uploadFile`: preparing, a real
 * percentage, then the server's completion), then joined to the room with
 * `POST .../photos` (shown as "Checking" while that runs). A failed photo keeps its prepared bytes
 * and offers Try again. A photo the server is still scanning has no link yet and says so. Photos
 * never set a size. Sizes come from `MeasurementSheet` (`POST .../measurements`); the note is
 * saved with `PUT .../note`. Viewers and commenters read the same screen with no controls.
 */
export function SiteCaptureRoomScreen({ planId, roomId }: { planId: string; roomId: string }) {
  const offline = useOffline();
  const load = useLoad(
    () => siteCaptureApi.room(planId, roomId),
    `site-capture-room:${planId}:${roomId}`,
  );
  const room = load.data;
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [added, setAdded] = useState<string[]>([]);
  const [choosing, setChoosing] = useState(false);
  const [sheet, setSheet] = useState<CaptureKind | null>(null);
  const [notice, setNotice] = useState<{ tone: 'neutral' | 'danger'; text: string } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [savingNote, setSavingNote] = useState(false);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const live = useRef(true);
  // A counter, not the clock: each picked photo gets its own key, even the same file twice.
  const seq = useRef(0);
  useEffect(() => {
    live.current = true;
    const t = timers.current;
    return () => {
      live.current = false;
      for (const id of t.values()) clearTimeout(id);
      t.clear();
    };
  }, []);

  // A new photo is scanned after it is joined, so the answer to that call has no link for it yet.
  const waiting = (room?.photos ?? []).filter((p) => !photoUri(p)).length;
  const [checks, setChecks] = useState(0);
  usePolling(
    async () => {
      const next = await siteCaptureApi.room(planId, roomId);
      if (!live.current) return;
      setChecks((n) => n + 1);
      load.setData(next);
    },
    { enabled: waiting > 0 && checks < CHECKS && !offline, intervalMs: CHECK_EVERY_MS },
  );

  const patch = (key: string, next: Partial<Upload>) => {
    if (!live.current) return;
    setUploads((list) => list.map((u) => (u.key === key ? { ...u, ...next } : u)));
  };
  const stopTimer = (key: string) => {
    const id = timers.current.get(key);
    if (id) clearTimeout(id);
    timers.current.delete(key);
  };

  const send = async (u: Upload) => {
    patch(u.key, { phase: u.prepared ? 'uploading' : 'preparing', progress: 0, slow: false });
    let fileId = u.fileId;
    try {
      if (!fileId) {
        const up = await uploadFile(u.picked, 'site_photo', {
          ...(u.prepared ? { prepared: u.prepared } : {}),
          onPrepared: (prepared) => patch(u.key, { prepared }),
          onPhase: (phase) => {
            if (phase === 'uploading') {
              patch(u.key, { phase: 'uploading' });
              stopTimer(u.key);
              timers.current.set(
                u.key,
                setTimeout(() => patch(u.key, { slow: true }), SLOW_AFTER_MS),
              );
            }
          },
          onProgress: (progress) => patch(u.key, { progress }),
        });
        fileId = up.fileId;
        patch(u.key, { fileId });
      }
      stopTimer(u.key);
      patch(u.key, { phase: 'checking', slow: false });
      const next = await siteCaptureApi.addPhoto(planId, roomId, fileId);
      if (!live.current) return;
      load.setData(next);
      setChecks(0);
      setUploads((list) => list.filter((x) => x.key !== u.key));
      setAdded((a) => [...a, fileId!]);
    } catch (e) {
      stopTimer(u.key);
      if (isLimit(e)) {
        setUploads((list) => list.filter((x) => x.key !== u.key));
        setNotice({ tone: 'danger', text: CAPTURE.photoLimit });
        return;
      }
      patch(u.key, { phase: 'failed', slow: false });
    }
  };

  const pick = async (source: 'camera' | 'library') => {
    setChoosing(false);
    setNotice(null);
    const picked = await pickRoomPhoto(source);
    if (!picked) return;
    if (picked === 'denied') {
      setNotice({ tone: 'danger', text: CAPTURE.photoDenied });
      return;
    }
    const u: Upload = {
      key: `${picked.uri}#${(seq.current += 1)}`,
      uri: picked.uri,
      phase: 'preparing',
      progress: 0,
      picked,
      slow: false,
    };
    setUploads((list) => [...list, u]);
    void send(u);
  };

  if (!room) {
    const gone = load.error instanceof ApiError && load.error.status === 404;
    return (
      <PushedScreen title={CAPTURE.title}>
        {load.error ? (
          <View style={styles.gap} testID="capture-room-error">
            <Banner
              tone="neutral"
              title={gone ? CAPTURE.notAvailable : offline ? CAPTURE.offline : CAPTURE.roomFailed}
            />
            {gone ? null : (
              <Button label={CAPTURE.tryAgain} variant="secondary" onPress={load.reload} />
            )}
          </View>
        ) : (
          <View accessibilityLabel={CAPTURE.loadingRoom}>
            <Skeleton preset="row" />
          </View>
        )}
      </PushedScreen>
    );
  }

  const writable = room.my_role === 'owner' || room.my_role === 'editor';
  const anySlow = uploads.some((u) => u.phase === 'uploading' && u.slow);
  const full = room.photos.length + uploads.length >= room.limits.photos_per_room;
  const sizeState = roomState(room.measurements);
  const noteText = note ?? room.note ?? '';
  const total = room.photos.length + uploads.length;

  const tiles: { photo: GridPhoto; upload: Upload | null; added: boolean }[] = [
    ...room.photos.map((p) => ({
      photo: {
        key: p.file_id,
        uri: photoUri(p),
        phase: photoUri(p) ? ('ready' as const) : ('checking' as const),
      },
      upload: null,
      added: added.includes(p.file_id),
    })),
    ...uploads.map((u) => ({
      photo: {
        key: u.key,
        uri: u.uri,
        phase: u.phase,
        progress: u.progress,
        slow: u.slow,
      },
      upload: u,
      added: false,
    })),
  ];

  const saveNote = async () => {
    setSavingNote(true);
    setNotice(null);
    try {
      const next = await siteCaptureApi.putNote(planId, roomId, noteText);
      load.setData(next);
      setNote(null);
      setNotice({ tone: 'neutral', text: CAPTURE.noteSaved });
    } catch (e) {
      setNotice({
        tone: 'danger',
        text:
          e instanceof ApiError && e.code === 'BLOCKED_TEXT' ? CAPTURE.blocked : CAPTURE.noteFailed,
      });
    } finally {
      setSavingNote(false);
    }
  };

  return (
    <PushedScreen title={roomWord(room.name)}>
      <Text variant="caption" tone="secondary" testID="capture-room-plan">
        {room.plan_title}
      </Text>
      {anySlow ? (
        <View style={styles.slow} testID="capture-slow" accessibilityLiveRegion="polite">
          <Icon name="status-pending" size={size.iconMd} color={color.infoText} />
          <Text variant="body" style={{ color: color.infoText }}>
            <Text variant="label" style={{ color: color.infoText }}>
              {CAPTURE.slow}
            </Text>{' '}
            {CAPTURE.slowRest}
          </Text>
        </View>
      ) : null}
      <View style={styles.summary}>
        {sizeState ? <StateChip state={sizeState} /> : <NoSizeChip />}
        <Text variant="body" tone="secondary">
          {CAPTURE.roomLine(roomWord(room.name), room.photos.length)}
        </Text>
      </View>
      {notice ? <Banner tone={notice.tone} title={notice.text} /> : null}

      <Text variant="title2" accessibilityRole="header">
        {CAPTURE.photosHeading}
      </Text>
      {tiles.length ? (
        <View style={styles.grid} testID="capture-photos">
          {tiles.map((t, i) => (
            <View key={t.photo.key} style={styles.cell} testID={`capture-photo-${t.photo.phase}`}>
              <UploadTile
                photo={t.photo}
                position={i + 1}
                total={total}
                title={roomWord(room.name)}
                {...(t.upload
                  ? {
                      onRetry: () => void send(t.upload!),
                      onRemove: (key: string) =>
                        setUploads((list) => list.filter((x) => x.key !== key)),
                    }
                  : {})}
              />
              {t.photo.phase === 'ready' && t.added ? (
                <View style={styles.added} testID="capture-photo-added-chip">
                  <Icon name="check" size={size.iconSm} color={color.successText} />
                  <Text variant="caption" style={{ color: color.successText }}>
                    {CAPTURE.added}
                  </Text>
                </View>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
      {writable ? (
        <Button
          label={CAPTURE.takeOrAdd}
          icon="camera"
          variant="secondary"
          disabled={offline || full}
          reason={offline ? CAPTURE.offline : full ? CAPTURE.photoLimit : undefined}
          onPress={() => setChoosing(true)}
          testID="capture-take-photos"
        />
      ) : null}

      <View style={styles.gapSm}>
        <Text variant="title2" accessibilityRole="header">
          {CAPTURE.sizesHeading}
        </Text>
        <Text variant="body" tone="secondary">
          {CAPTURE.rule}
        </Text>
      </View>
      <View testID="capture-sizes">
        {(['length', 'width', 'height'] as const).map((kind) => {
          const m = room.measurements.find((x) => x.kind === kind) ?? null;
          return m ? (
            <MeasurementRow key={kind} m={m} />
          ) : (
            <View key={kind} style={styles.row} testID={`capture-size-${kind}`}>
              <Text variant="bodyLg" style={[styles.flex, styles.strong]}>
                {KIND_LABEL[kind]}
              </Text>
              <NoSizeChip />
              {writable ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${CAPTURE.add} ${KIND_LABEL[kind].toLowerCase()}`}
                  onPress={() => setSheet(kind)}
                  disabled={offline}
                  hitSlop={space[8]}
                  style={styles.addLink}
                  testID={`capture-add-${kind}`}
                >
                  <Text variant="label" tone="link">
                    {CAPTURE.add}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          );
        })}
        {room.measurements
          .filter((m) => m.kind !== 'length' && m.kind !== 'width' && m.kind !== 'height')
          .map((m) => (
            <MeasurementRow key={m.id} m={m} />
          ))}
      </View>
      {writable ? (
        <Button
          label={CAPTURE.addMeasurement}
          icon="measure"
          variant="secondary"
          disabled={offline || room.measurements.length >= room.limits.measurements_per_room}
          reason={offline ? CAPTURE.offline : undefined}
          onPress={() => setSheet('length')}
          testID="capture-add-measurement"
        />
      ) : null}

      {writable ? (
        <View style={styles.gapSm}>
          <TextField
            label={CAPTURE.notes}
            value={noteText}
            onChangeText={setNote}
            multiline
            maxLength={500}
            showCounter
            counterStyle="spaced"
            testID="capture-note"
          />
          {note !== null && note !== (room.note ?? '') ? (
            <Button
              label={CAPTURE.saveNote}
              variant="secondary"
              loading={savingNote}
              disabled={offline}
              reason={offline ? CAPTURE.offline : undefined}
              onPress={() => void saveNote()}
              testID="capture-save-note"
            />
          ) : null}
        </View>
      ) : (
        <View style={styles.gapSm}>
          <Text variant="label">{CAPTURE.notes}</Text>
          <Text variant="body" tone="secondary" testID="capture-note-read">
            {room.note ?? CAPTURE.noNote}
          </Text>
        </View>
      )}

      <BottomSheet visible={choosing} onClose={() => setChoosing(false)} title={CAPTURE.takeOrAdd}>
        <View style={styles.gap}>
          <Button
            label={CAPTURE.takePhoto}
            icon="camera"
            onPress={() => void pick('camera')}
            testID="capture-pick-camera"
          />
          <Button
            label={CAPTURE.choosePhoto}
            icon="gallery"
            variant="secondary"
            onPress={() => void pick('library')}
            testID="capture-pick-library"
          />
        </View>
      </BottomSheet>
      {sheet ? (
        <MeasurementSheet
          planId={planId}
          roomId={roomId}
          initialKind={sheet}
          onClose={() => setSheet(null)}
          onSaved={(next: SiteCaptureRoom) => {
            load.setData(next);
            setSheet(null);
          }}
        />
      ) : null}
    </PushedScreen>
  );
}

/** The room's size state: the weaker of length and width, or null without both. */
export function roomState(ms: readonly CaptureMeasurement[]) {
  const l = ms.find((m) => m.kind === 'length');
  const w = ms.find((m) => m.kind === 'width');
  if (!l || !w) return null;
  const rank = { estimated: 0, calibrated: 1, site_verified: 2 } as const;
  return rank[l.state] <= rank[w.state] ? l.state : w.state;
}

function MeasurementRow({ m }: { m: CaptureMeasurement }) {
  const label = m.label ?? KIND_LABEL[m.kind];
  return (
    <View style={styles.row} testID={`capture-measurement-${m.kind}`}>
      <View style={styles.flex}>
        <Text variant="bodyLg" style={styles.strong}>
          {label}
        </Text>
        <Text variant="body" tone="secondary">
          {CAPTURE.by(m.measured_by, formatDay(m.measured_at))}
        </Text>
        {m.note ? (
          <Text variant="caption" tone="tertiary">
            {m.note}
          </Text>
        ) : null}
      </View>
      <View style={styles.value}>
        <Text variant="bodyLg" style={styles.strong}>
          {mm(m.value_mm)}
        </Text>
        <StateChip state={m.state} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: space[12] },
  gapSm: { gap: space[8] },
  strong: { fontWeight: '600' },
  slow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    padding: space[12],
    borderRadius: radius.card,
    backgroundColor: color.infoBg,
  },
  summary: { flexDirection: 'row', alignItems: 'center', gap: space[12], flexWrap: 'wrap' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  cell: { width: '31%' },
  added: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[4],
    marginTop: space[4],
    paddingHorizontal: space[8],
    paddingVertical: space[2],
    borderRadius: radius.ctl,
    backgroundColor: color.successBg,
    alignSelf: 'flex-start',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    paddingVertical: space[16],
    borderBottomWidth: size.hairline,
    borderBottomColor: color.borderSubtle,
    minHeight: size.target,
  },
  value: { alignItems: 'flex-end', gap: space[4] },
  addLink: { minHeight: size.target, justifyContent: 'center', paddingHorizontal: space[8] },
});
