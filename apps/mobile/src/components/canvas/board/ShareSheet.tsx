import type { CanvasExport, CanvasShareState } from '@tatva/contracts';
import { randomUUID } from 'expo-crypto';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Share, StyleSheet, View } from 'react-native';
import { ApiError } from '@/lib/api';
import {
  fileBody,
  handFile,
  moodboardLink,
  moodboardShareApi,
  shareMessage,
  type FileFormat,
  type PageShape,
} from '@/lib/canvas/moodboard-share';
import { useCopyLink } from '@/lib/copy-link';
import { formatDay } from '@/lib/dates';
import { space } from '@/theme';
import { Button } from '../../Button';
import { Checkbox } from '../../Choice';
import { ListRow } from '../../Display';
import { Banner, Skeleton } from '../../States';
import { Text } from '../../Text';
import { CanvasSheet } from '../CanvasSheet';
import { Chips } from './parts';
import { SHARE_WORDS as W } from './share-copy';

type Role = 'viewer' | 'commenter';
const DAYS = [7, 30, 90] as const;
const FORMATS: readonly FileFormat[] = ['png', 'jpg', 'pdf'];
const SHAPES: readonly PageShape[] = ['4_3', 'a4', '9_16'];
const POLL_MS = 1500;

/**
 * MB-09 (SCR-27): one sheet with Link, Export and Present. Tatva sends nothing itself: a link and a
 * file both go to the phone's own share menu, where the person picks WhatsApp and who gets it, or
 * the link is copied for them to paste.
 */
export function ShareSheet({
  visible,
  onClose,
  docId,
  offline,
  onPresent,
  canPresent,
}: {
  visible: boolean;
  onClose: () => void;
  docId: string;
  offline: boolean;
  onPresent: () => void;
  canPresent: boolean;
}) {
  const [state, setState] = useState<CanvasShareState | 'failed' | null>(null);
  const [part, setPart] = useState<'link' | 'file' | null>(null);
  const load = useCallback(
    () =>
      moodboardShareApi.state(docId).then(
        (s) => setState(s),
        () => setState('failed'),
      ),
    [docId],
  );
  useEffect(() => {
    if (visible && !offline) void load();
  }, [visible, offline, load]);

  const ready = state !== null && state !== 'failed' ? state : null;
  const only = ready !== null && !ready.can_link && !ready.can_export;
  const present = (
    <ListRow
      icon="present"
      title={W.present}
      supporting={W.presentHint}
      disabled={!canPresent}
      disabledReason={W.nothing}
      onPress={onPresent}
      testID="share-present"
    />
  );
  return (
    <CanvasSheet visible={visible} onClose={onClose} title={W.title}>
      <View style={styles.body} testID="moodboard-share">
        {/* Offline it is the one thing that works, so it comes first. */}
        {offline ? present : null}
        {offline ? <Banner tone="warning" title={W.offline} /> : null}
        {!offline && state === null ? <Skeleton block={space[64] * 2} /> : null}
        {!offline && state === 'failed' ? (
          <Banner
            tone="danger"
            title={W.failed}
            action={
              <Button
                size="md"
                variant="secondary"
                fullWidth={false}
                label={W.retry}
                onPress={() => {
                  setState(null);
                  void load();
                }}
              />
            }
          />
        ) : null}
        {!only && (offline || ready?.can_link) ? (
          <ListRow
            icon="link"
            title={W.link}
            supporting={W.linkHint}
            disabled={offline}
            expanded={offline ? undefined : part === 'link'}
            onPress={() => setPart(part === 'link' ? null : 'link')}
            testID="share-link"
          />
        ) : null}
        {ready?.can_link && !offline && part === 'link' ? (
          <LinkPart docId={docId} state={ready} reload={load} />
        ) : null}
        {!only && (offline || ready?.can_export) ? (
          <ListRow
            icon="download"
            title={W.file}
            supporting={W.fileHint}
            disabled={offline}
            expanded={offline ? undefined : part === 'file'}
            onPress={() => setPart(part === 'file' ? null : 'file')}
            testID="share-file"
          />
        ) : null}
        {ready?.can_export && !offline ? (
          // Kept mounted while its row is closed, so a file being made is not forgotten.
          <View style={part === 'file' ? undefined : styles.shut}>
            <FilePart docId={docId} photos={ready.own_photos} />
          </View>
        ) : null}
        {offline ? null : present}
      </View>
    </CanvasSheet>
  );
}

function LinkPart({
  docId,
  state,
  reload,
}: {
  docId: string;
  state: CanvasShareState;
  reload: () => Promise<void>;
}) {
  const [role, setRole] = useState<Role>('viewer');
  const [days, setDays] = useState<(typeof DAYS)[number]>(30);
  const [photos, setPhotos] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [said, setSaid] = useState<{ tone: 'danger' | 'success'; words: string } | null>(null);
  const address = moodboardLink('t') !== null;
  const copyLink = useCopyLink();

  // The address is known only as the link is made, so each press makes its own link.
  const make = async (then: 'share' | 'copy') => {
    setBusy(then);
    setSaid(null);
    try {
      const made = await moodboardShareApi.link(
        docId,
        { role, expires_in_days: days, include_photos: photos },
        randomUUID(),
      );
      const url = moodboardLink(made.token);
      if (url && then === 'copy') await copyLink(url);
      else if (url) await Share.share({ message: shareMessage(url) }).catch(() => undefined);
      await reload();
    } catch {
      setSaid({ tone: 'danger', words: W.linkFailed });
    } finally {
      setBusy(null);
    }
  };
  const stop = async (id: string) => {
    setBusy(id);
    setSaid(null);
    try {
      await moodboardShareApi.stop(id);
      setSaid({ tone: 'success', words: W.stopped });
      await reload();
    } catch {
      setSaid({ tone: 'danger', words: W.stopFailed });
    } finally {
      setBusy(null);
    }
  };
  return (
    <View style={styles.part} testID="share-link-part">
      <Chips
        items={(['viewer', 'commenter'] as const).map((r) => [r, W.roles[r]])}
        label={W.who}
        value={role}
        onChange={setRole}
      />
      <Text variant="small" tone="secondary">
        {W.roleHelp[role]}
      </Text>
      <Text variant="label">{W.lasts}</Text>
      <Chips
        items={DAYS.map((d) => [d, W.days(d)])}
        label={W.lasts}
        value={days}
        onChange={setDays}
      />
      {state.own_photos ? (
        <Checkbox
          label={W.photos}
          description={photos ? W.photosIn : W.photosOut(state.own_photos)}
          checked={photos}
          onChange={setPhotos}
        />
      ) : null}
      <Button
        label={W.makeLink}
        icon="share"
        loading={busy === 'share'}
        loadingLabel={W.makingLink}
        disabled={busy !== null || !address}
        reason={address ? undefined : W.noAddress}
        onPress={() => void make('share')}
        testID="make-link"
      />
      <Button
        label={W.copyLink}
        icon="link"
        variant="secondary"
        loading={busy === 'copy'}
        loadingLabel={W.makingLink}
        disabled={busy !== null || !address}
        onPress={() => void make('copy')}
        testID="copy-link"
      />
      {said ? <Banner tone={said.tone} title={said.words} /> : null}
      <Text variant="label">{state.links.length ? W.links : W.noLinks}</Text>
      {state.links.map((l) => (
        <View key={l.id} style={styles.row}>
          <View style={styles.grow}>
            <Text variant="body">{W.roles[l.role]}</Text>
            <Text variant="caption" tone="secondary">
              {W.until(formatDay(l.expires_at))}
            </Text>
          </View>
          <Button
            size="md"
            variant="secondary"
            fullWidth={false}
            label={W.stop}
            accessibilityLabel={`${W.stop}, ${W.roles[l.role]}, ${W.until(formatDay(l.expires_at))}`}
            loading={busy === l.id}
            disabled={busy !== null}
            onPress={() => void stop(l.id)}
          />
        </View>
      ))}
    </View>
  );
}

type Making =
  | { kind: 'idle' }
  | { kind: 'making'; file: CanvasExport | null }
  | { kind: 'ready'; file: CanvasExport }
  | { kind: 'failed'; words: string };

function FilePart({ docId, photos }: { docId: string; photos: number }) {
  const [format, setFormat] = useState<FileFormat>('pdf');
  const [shape, setShape] = useState<PageShape>('a4');
  const [now, setNow] = useState<Making>({ kind: 'idle' });
  const [handing, setHanding] = useState(false);
  const [lost, setLost] = useState(false);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  const put = (next: Making) => live.current && setNow(next);

  useEffect(() => {
    if (now.kind !== 'making' || !now.file) return;
    const { id } = now.file;
    const t = setTimeout(() => {
      moodboardShareApi.file(id).then(
        (f) =>
          put(
            f.status === 'ready'
              ? { kind: 'ready', file: f }
              : f.status === 'failed'
                ? { kind: 'failed', words: W.fileFailed }
                : f.status === 'cancelled'
                  ? { kind: 'idle' }
                  : { kind: 'making', file: f },
          ),
        // One missed answer on a slow line is not a failed file: ask again.
        () => put({ kind: 'making', file: { ...now.file! } }),
      );
    }, POLL_MS);
    return () => clearTimeout(t);
  }, [now]);

  const make = async () => {
    setLost(false);
    setNow({ kind: 'making', file: null });
    try {
      put({
        kind: 'making',
        file: await moodboardShareApi.make(docId, fileBody(format, shape), randomUUID()),
      });
    } catch (e) {
      const code = e instanceof ApiError ? e.code : null;
      put({
        kind: 'failed',
        words:
          code === 'CANVAS_EXPORT_ACTIVE'
            ? W.fileBusy
            : code === 'RATE_LIMITED'
              ? W.fileLimit
              : W.fileFailed,
      });
    }
  };
  const cancel = async (f: CanvasExport) => {
    setNow({ kind: 'idle' });
    await moodboardShareApi.cancel(f.id).catch(() => undefined);
  };
  /** The private address of a file lasts minutes, so it is asked for again when it is needed. */
  const fresh = async (f: CanvasExport) => {
    const url = (await moodboardShareApi.file(f.id)).download_url;
    if (!url) throw new Error('gone');
    return url;
  };
  const hand = async (f: CanvasExport, how: 'open' | 'share') => {
    setHanding(true);
    setLost(false);
    try {
      const url = await fresh(f);
      if (how === 'open') await Linking.openURL(url);
      else await handFile(url, f.format, 'Tatva moodboard');
    } catch {
      setLost(true);
    } finally {
      setHanding(false);
    }
  };

  return (
    <View style={styles.part} testID="share-file-part" accessibilityLiveRegion="polite">
      {now.kind === 'idle' || now.kind === 'failed' ? (
        <>
          <Text variant="label">{W.format}</Text>
          <Chips
            items={FORMATS.map((f) => [f, W.formats[f]])}
            label={W.format}
            value={format}
            onChange={setFormat}
          />
          <Text variant="label">{W.shape}</Text>
          <Chips
            items={SHAPES.map((x) => [x, W.shapes[x]])}
            label={W.shape}
            value={shape}
            onChange={setShape}
          />
          {format === 'pdf' ? (
            <Text variant="small" tone="secondary">
              {W.pdfList}
            </Text>
          ) : null}
          {photos ? (
            <Text variant="small" tone="secondary">
              {W.filePhotos}
            </Text>
          ) : null}
          {now.kind === 'failed' ? <Banner tone="danger" title={now.words} /> : null}
          <Button
            label={now.kind === 'failed' ? W.retry : W.makeFile}
            onPress={() => void make()}
            testID="make-file"
          />
        </>
      ) : null}
      {now.kind === 'making' ? (
        <View style={styles.row}>
          <Text variant="body" style={styles.grow} testID="file-status">
            {W.preparing}
          </Text>
          {now.file ? (
            <Button
              size="md"
              variant="secondary"
              fullWidth={false}
              label={W.cancel}
              onPress={() => void cancel(now.file!)}
            />
          ) : null}
        </View>
      ) : null}
      {now.kind === 'ready' ? (
        <>
          <Text variant="body" testID="file-status">
            {W.ready}
          </Text>
          <Button
            label={W.share}
            icon="share"
            loading={handing}
            onPress={() => void hand(now.file, 'share')}
            testID="share-made-file"
          />
          <Button
            label={W.open}
            variant="secondary"
            disabled={handing}
            onPress={() => void hand(now.file, 'open')}
          />
          <Button
            label={W.another}
            variant="tertiary"
            disabled={handing}
            onPress={() => setNow({ kind: 'idle' })}
          />
          {lost ? <Banner tone="danger" title={W.saveFailed} /> : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: space[8], paddingBottom: space[16] },
  part: { gap: space[12], paddingLeft: space[8], paddingBottom: space[12] },
  shut: { display: 'none' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[12] },
  grow: { flex: 1 },
});
