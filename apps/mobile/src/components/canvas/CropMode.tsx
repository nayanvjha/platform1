import { CANVAS_CROP_SHAPES, type CanvasCropShape } from '@tatva/contracts';
import { NO_CROP, scene, type CropInsets } from '@tatva/core';
import type { IconName } from '@tatva/icons';
import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import {
  BackHandler,
  Image,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type DimensionValue,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { canvasDocsApi } from '@/lib/canvas/api';
import { API_BASE_URL } from '@/lib/config';
import { HANDLE_TARGET } from '@/lib/editor/gestures';
import { sessionStore } from '@/lib/session/store';
import { color, space } from '@/theme';
import { Button } from '../Button';
import { FilterChip } from '../Display';
import { IconButton } from '../IconButton';
import { ErrorState, Skeleton } from '../States';
import { Text } from '../Text';
import { CANVAS_EDIT as W } from './canvas-edit-copy';

type Edge = scene.CropEdge;
/** The corners a finger can take, in the order of `W.corners`. */
const CORNERS: { edges: Edge[]; x: 0 | 1; y: 0 | 1 }[] = [
  { edges: ['t', 'l'], x: 0, y: 0 },
  { edges: ['t', 'r'], x: 1, y: 0 },
  { edges: ['b', 'r'], x: 1, y: 1 },
  { edges: ['b', 'l'], x: 0, y: 1 },
];
const NUDGES: { dir: 'left' | 'up' | 'down' | 'right'; icon: IconName; by: [number, number] }[] = [
  { dir: 'left', icon: 'arrow-left', by: [-0.05, 0] },
  { dir: 'up', icon: 'arrow-up', by: [0, -0.05] },
  { dir: 'down', icon: 'arrow-down', by: [0, 0.05] },
  { dir: 'right', icon: 'arrow-right', by: [0.05, 0] },
];
/** A window this close to the suggested one settles on it. */
const SNAP = 0.02;
const pct = (n: number) => `${n * 100}%` as DimensionValue;

/**
 * SMC-04: crop on the phone, as a screen of its own over the canvas (as Present is), so a finger on
 * the picture never scrolls a sheet. Drag a corner or the window, or pinch; every step also has a
 * button. Nothing changes until Apply; Cancel and Android's back leave the item as it was.
 */
export function CropMode({
  docId,
  el,
  onApply,
  onCancel,
}: {
  docId: string;
  el: scene.SceneElement;
  onApply: (fields: ReturnType<typeof scene.cropFields> | null) => void;
  onCancel: () => void;
}) {
  const fileId = el.props.file_id as string;
  const [source, setSource] = useState<{ uri: string; headers: Record<string, string> } | null>(
    null,
  );
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [focus, setFocus] = useState<scene.FocusBox | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    const uri = `${API_BASE_URL}/canvas/documents/${encodeURIComponent(docId)}/files/${encodeURIComponent(fileId)}?variant=display`;
    void (async () => {
      try {
        const headers = { Authorization: `Bearer ${await sessionStore.get()}` };
        const size = await new Promise<{ w: number; h: number }>((ok, no) =>
          Image.getSizeWithHeaders(uri, headers, (w, h) => ok({ w, h }), no),
        );
        if (!live) return;
        setSource({ uri, headers });
        setNatural(size);
      } catch {
        if (live) setFailed(true);
      }
    })();
    // Without a suggestion the crop works the same, so a failure here says nothing.
    void canvasDocsApi
      .focus(docId, fileId)
      .then((r) => live && setFocus(r.focus_box))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [docId, fileId, tries]);
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      onCancel();
      return true;
    });
    return () => back.remove();
  }, [onCancel]);

  if (failed)
    return (
      <View style={styles.fill}>
        <ErrorState
          title={W.notOpened}
          message={W.notOpenedWhy}
          onRetry={() => {
            setFailed(false);
            setTries((n) => n + 1);
          }}
        />
        <Button label={W.cancel} variant="tertiary" onPress={onCancel} />
      </View>
    );
  if (!source || !natural)
    return (
      <View style={styles.fill}>
        <Skeleton block={space[80] * 4} />
        <Button label={W.cancel} variant="tertiary" onPress={onCancel} />
      </View>
    );
  return (
    <Stage
      el={el}
      source={source}
      natural={natural}
      focus={focus}
      onApply={onApply}
      onCancel={onCancel}
    />
  );
}

function Stage({
  el,
  source,
  natural,
  focus,
  onApply,
  onCancel,
}: {
  el: scene.SceneElement;
  source: { uri: string; headers: Record<string, string> };
  natural: { w: number; h: number };
  focus: scene.FocusBox | null;
  onApply: (fields: ReturnType<typeof scene.cropFields> | null) => void;
  onCancel: () => void;
}) {
  const win = useWindowDimensions();
  const [start] = useState(() => scene.startCrop(el, natural));
  const [shown, setShown] = useState<CropInsets>(start.shown);
  const [flip, setFlip] = useState(() => scene.flipOf(el.props));
  const [shape, setShape] = useState<CanvasCropShape>('free');
  const [room, setRoom] = useState({ w: win.width, h: win.height / 2 });
  const from = useRef<CropInsets>(start.shown);
  const onSuggested = useRef(false);

  const lock = scene.lockFor(start, shape);
  const suggestion = scene.suggestedWindow(start, shape, focus, flip);
  const offer = suggestion && !scene.sameWindow(suggestion, shown) ? suggestion : null;
  const pad = HANDLE_TARGET / 2;
  const w = Math.min(room.w - pad * 2, (room.h - pad * 2) * start.aspect);
  const h = w / start.aspect;

  /** A finger's window, settling on the suggested one with a light tick when it comes close. */
  const drag = (next: CropInsets) => {
    const near = !!suggestion && scene.sameWindow(next, suggestion, SNAP);
    if (near && !onSuggested.current)
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    onSuggested.current = near;
    setShown(near ? suggestion : next);
  };
  // The gesture callbacks below run on touch events, not during render; the React compiler rule
  // cannot see that through the gesture-handler builder chain (as in CanvasScreen).
  /* eslint-disable react-hooks/refs */
  const begin = () => {
    from.current = shown;
  };
  const move = Gesture.Pan()
    .runOnJS(true)
    .maxPointers(1)
    .withTestId('crop-move')
    .onStart(begin)
    .onUpdate((e) => drag(scene.moveInsets(from.current, e.translationX / w, e.translationY / h)));
  const pinch = Gesture.Pinch()
    .runOnJS(true)
    .withTestId('crop-pinch')
    .onStart(begin)
    // Fingers apart make the picture larger in the window, so the window covers less of it.
    .onUpdate((e) => drag(scene.scaleInsets(from.current, 1 / Math.max(e.scale, 0.01))));
  const corners = CORNERS.map((k, i) => ({
    ...k,
    label: W.corners[i]!,
    gesture: Gesture.Pan()
      .runOnJS(true)
      .withTestId(`crop-corner-${i}`)
      .onStart(begin)
      .onUpdate((e) =>
        drag(
          scene.resizeInsets(from.current, k.edges, e.translationX / w, e.translationY / h, lock),
        ),
      ),
  }));
  /* eslint-enable react-hooks/refs */

  const insets = useSafeAreaInsets();
  const turn = (axis: 'x' | 'y') => {
    setFlip((f) => ({ ...f, [axis]: !f[axis] }));
    setShown((c) => scene.mirrorInsets(c, { x: axis === 'x', y: axis === 'y' }));
  };
  const wide = 1 - shown.l - shown.r;
  const tall = 1 - shown.t - shown.b;
  const box = (c: CropInsets) => ({
    left: pct(c.l),
    top: pct(c.t),
    width: pct(1 - c.l - c.r),
    height: pct(1 - c.t - c.b),
  });

  return (
    <View style={styles.fill} testID="canvas-crop" accessibilityViewIsModal>
      <Text
        variant="title3"
        accessibilityRole="header"
        style={[styles.title, { marginTop: insets.top }]}
      >
        {W.crop}
      </Text>
      <GestureDetector gesture={pinch}>
        <View
          style={styles.stage}
          collapsable={false}
          onLayout={(e) => {
            const { width, height } = e.nativeEvent.layout;
            setRoom({ w: width, h: height });
          }}
        >
          <View style={{ width: w, height: h }} testID="crop-picture">
            <Image
              accessible
              accessibilityRole="image"
              accessibilityLabel={W.cropPicture}
              source={[source]}
              resizeMode="stretch"
              style={[
                StyleSheet.absoluteFill,
                { transform: [{ scaleX: flip.x ? -1 : 1 }, { scaleY: flip.y ? -1 : 1 }] },
              ]}
              accessibilityIgnoresInvertColors
            />
            <View style={[styles.shade, { left: 0, right: 0, top: 0, height: pct(shown.t) }]} />
            <View style={[styles.shade, { left: 0, right: 0, bottom: 0, height: pct(shown.b) }]} />
            <View
              style={[
                styles.shade,
                { left: 0, width: pct(shown.l), top: pct(shown.t), bottom: pct(shown.b) },
              ]}
            />
            <View
              style={[
                styles.shade,
                { right: 0, width: pct(shown.r), top: pct(shown.t), bottom: pct(shown.b) },
              ]}
            />
            {offer ? (
              <View
                pointerEvents="none"
                style={[styles.suggested, box(offer)]}
                testID="crop-suggested"
              />
            ) : null}
            <GestureDetector gesture={move}>
              <View
                collapsable={false}
                accessible
                accessibilityLabel={W.window(wide, tall)}
                style={[styles.window, box(shown)]}
                testID="crop-window"
              />
            </GestureDetector>
            {corners.map((k) => (
              <GestureDetector key={k.label} gesture={k.gesture}>
                <View
                  collapsable={false}
                  accessibilityLabel={k.label}
                  style={[
                    styles.handle,
                    { left: pct(shown.l + wide * k.x), top: pct(shown.t + tall * k.y) },
                  ]}
                >
                  <View style={styles.knob} />
                </View>
              </GestureDetector>
            ))}
          </View>
        </View>
      </GestureDetector>
      {start.fixed ? null : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.strip}
          contentContainerStyle={styles.chips}
          accessibilityRole="radiogroup"
          accessibilityLabel={W.shape}
        >
          {CANVAS_CROP_SHAPES.map((s) => (
            <FilterChip
              key={s.aspect}
              single
              label={s.label}
              selected={shape === s.aspect}
              onPress={() => {
                setShape(s.aspect);
                setShown((c) => scene.shapeWindow(start, c, s.aspect));
              }}
            />
          ))}
        </ScrollView>
      )}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.strip}
        contentContainerStyle={styles.chips}
      >
        {offer ? (
          <FilterChip
            label={W.useSuggested}
            selected={false}
            onPress={() => setShown(offer)}
            testID="crop-use-suggested"
          />
        ) : null}
        <FilterChip label={W.flipX} selected={flip.x} onPress={() => turn('x')} />
        <FilterChip label={W.flipY} selected={flip.y} onPress={() => turn('y')} />
        {start.fixed ? null : (
          <FilterChip
            label={W.whole}
            selected={false}
            onPress={() => {
              setShape('free');
              setShown(NO_CROP);
            }}
          />
        )}
      </ScrollView>
      <View style={styles.nudges}>
        <IconButton
          icon="minus"
          label={W.smaller}
          onPress={() => setShown((c) => scene.scaleInsets(c, 0.9))}
        />
        {NUDGES.map((n) => (
          <IconButton
            key={n.dir}
            icon={n.icon}
            label={W.nudges[n.dir]}
            onPress={() => setShown((c) => scene.moveInsets(c, ...n.by))}
          />
        ))}
        <IconButton
          icon="add"
          label={W.larger}
          onPress={() => setShown((c) => scene.scaleInsets(c, 1.1))}
        />
      </View>
      <Text variant="caption" tone="secondary" style={styles.keeps}>
        {W.keeps}
      </Text>
      <View style={[styles.actions, { paddingBottom: insets.bottom + space[16] }]}>
        <View style={styles.action}>
          <Button label={W.cancel} variant="secondary" onPress={onCancel} />
        </View>
        <View style={styles.action}>
          <Button label={W.apply} onPress={() => onApply(scene.editFields(el, shown, flip))} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: color.bgPage },
  title: { paddingHorizontal: space[16], paddingVertical: space[8] },
  stage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.viewerBg,
  },
  shade: { position: 'absolute', backgroundColor: color.scrim },
  window: { position: 'absolute', borderWidth: space[2], borderColor: color.viewerText },
  suggested: {
    position: 'absolute',
    borderWidth: space[2],
    borderStyle: 'dashed',
    borderColor: color.borderSelected,
  },
  handle: {
    position: 'absolute',
    width: HANDLE_TARGET,
    height: HANDLE_TARGET,
    marginLeft: -HANDLE_TARGET / 2,
    marginTop: -HANDLE_TARGET / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  knob: {
    width: space[16],
    height: space[16],
    borderWidth: space[2],
    borderColor: color.borderSelected,
    backgroundColor: color.viewerText,
  },
  strip: { flexGrow: 0 },
  chips: { paddingHorizontal: space[16], paddingTop: space[8], gap: space[8] },
  nudges: {
    flexDirection: 'row',
    justifyContent: 'center',
    // Each is drawn 44 and pressed at 48, so neighbours need the room.
    gap: space[4],
    paddingTop: space[4],
  },
  keeps: { textAlign: 'center' },
  actions: { flexDirection: 'row', gap: space[8], padding: space[16] },
  action: { flex: 1 },
});
