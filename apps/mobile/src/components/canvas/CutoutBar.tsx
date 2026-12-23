import type { CanvasCutoutCheck, CanvasOpResult } from '@tatva/contracts';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { cutoutApi } from '@/lib/canvas/cutout';
import { color, space } from '@/theme';
import { Button } from '../Button';
import { Text } from '../Text';
import { CUTOUT_WORDS as W } from './editing-copy';

const ASK_EVERY = 2000;
/** After this long the strip lets go; choosing the picture again picks it up where it is. */
const PATIENCE = 90;

/**
 * MB-03 "Cut out" (`mvx_moodboard_cutout`): a strip over the tools for the one chosen picture. The
 * server says whether it may be cut out and why not; while it works the person can go on editing, or
 * cancel. The finished picture is placed above the original, which stays.
 */
export function CutoutBar({
  docId,
  pictureId,
  offline,
  onPlaced,
  onSay,
}: {
  docId: string;
  /** The one chosen picture that is saved, or null. */
  pictureId: string | null;
  offline: boolean;
  onPlaced: (r: CanvasOpResult) => void;
  onSay: (text: string) => void;
}) {
  const [known, setKnown] = useState<{ for: string; check: CanvasCutoutCheck } | null>(null);
  const [job, setJob] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [asked, setAsked] = useState(0);
  const say = useRef({ onPlaced, onSay });
  useEffect(() => {
    say.current = { onPlaced, onSay };
  });

  useEffect(() => {
    if (!pictureId || offline || job) return;
    let live = true;
    void cutoutApi.check(docId, pictureId).then(
      (check) => {
        if (!live) return;
        setKnown({ for: pictureId, check });
        if (check.job_id) setJob(check.job_id);
      },
      // Not known means not offered; choosing it again asks again.
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [docId, pictureId, offline, job, asked]);

  useEffect(() => {
    if (!job || offline) return;
    let live = true;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    const end = (text?: string) => {
      setJob(null);
      setAsked((n) => n + 1);
      if (text) say.current.onSay(text);
    };
    const ask = async () => {
      const s = await cutoutApi.read(job).catch((e: unknown) => e);
      if (!live) return;
      if (s instanceof ApiError && s.status === 404) return end(W.failed);
      if (!(s instanceof Error) && s && typeof s === 'object' && 'status' in s) {
        const state = s as Awaited<ReturnType<typeof cutoutApi.read>>;
        if (state.status === 'done') {
          if (state.placed?.elements.length) say.current.onPlaced(state.placed);
          return end();
        }
        if (state.status === 'failed') return end(W.failed);
        if (state.status === 'cancelled') return end();
      }
      tries += 1;
      if (tries >= PATIENCE) return end(W.slow);
      timer = setTimeout(() => void ask(), ASK_EVERY);
    };
    void ask();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [job, offline]);

  const start = async () => {
    if (!pictureId || starting) return;
    setStarting(true);
    try {
      setJob((await cutoutApi.start(docId, pictureId)).job_id);
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 0;
      onSay(status === 429 ? W.tooMany : W.failed);
    }
    setStarting(false);
  };

  if (job)
    return (
      <View style={styles.bar} testID="canvas-cutout">
        <Text variant="label" style={styles.words} accessibilityLiveRegion="polite">
          {offline ? W.waiting : W.working}
        </Text>
        <Button
          label={W.cancel}
          variant="tertiary"
          fullWidth={false}
          disabled={offline}
          onPress={() => {
            const stopped = job;
            setJob(null);
            void cutoutApi.cancel(stopped).then(
              () => onSay(W.cancelled),
              () => setJob(stopped),
            );
          }}
        />
      </View>
    );
  if (!pictureId) return null;
  const check = known?.for === pictureId ? known.check : null;
  if (!check && !offline) return null;
  const why = offline ? W.offline : check?.reason ? W.refused[check.reason] : null;
  return (
    <View style={styles.bar} testID="canvas-cutout">
      <Button
        label={W.cutOut}
        icon="crop"
        variant="secondary"
        fullWidth={false}
        loading={starting}
        loadingLabel={W.working}
        disabled={why !== null}
        onPress={() => void start()}
      />
      {why ? (
        <Text variant="caption" tone="secondary" style={styles.words}>
          {why}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    paddingHorizontal: space[16],
    paddingVertical: space[8],
    backgroundColor: color.surfaceRaised,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: color.borderSubtle,
  },
  words: { flex: 1 },
});
