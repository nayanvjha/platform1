/*
 * 02-SCREEN-SPECS.md section 4.1 "Canvas" (and 4.4 "Compare") on the phone: the source photo, the
 * selected concept or version through `PrivateImage` (display variant, fitted, never cropped so the
 * burned-in "Made with Tatva AI" mark stays whole), the "Tatva AI image" chip on generated pictures, pinch to
 * zoom and drag to pan (1x to 4x) with `Gesture.Pinch()` and `Gesture.Pan()` composed together and
 * double tap to toggle fit and 2x, and compare with `BeforeAfter`. Gestures follow
 * `editor/CanvasViewport.tsx` (`.runOnJS(true)`, no Reanimated).
 */

import { AI_PICTURE_LEVEL } from '@tatva/contracts';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Directions, Gesture, GestureDetector } from 'react-native-gesture-handler';
import { BeforeAfter } from '@/components/ai/BeforeAfter';
import { OutputLevelBadge } from '@/components/ai/OutputLevelBadge';
import { PrivateImage } from '@/components/ai/PrivateImage';
import { radius, size, space } from '@/theme';
import { workspaceColor as c } from '@/theme/workspace';
import { usePageScrollLock } from './page-scroll';
import { t } from './workspace-copy';
import { WsText } from './ws-kit';

export interface CanvasImage {
  fileId: string;
  label: string;
  /** "Tatva AI image" chip (generated pictures only). */
  ai: boolean;
  /** ARD 09: the chip's words when not "Tatva AI image" ("Tatva AI edit" on an edited version). */
  chip?: string;
}

export const ZOOM_MIN = 1;
export const ZOOM_MAX = 4;
const clampZoom = (z: number) => Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z));

export function DesignCanvas({
  image,
  beforeFileId,
  compare,
  overlay,
  empty,
  below,
  corner,
  photo,
}: {
  /**
   * AHS-P08.5 (only while `ahs_photo_tools` is on): the "Tatva AI visual idea" line under a Tatva
   * AI picture, compare drawn once per frame with "Show original" (or "Show previous" when the
   * picture is compared with the version it was edited from) and "Show idea", and a swipe left or
   * right at fit size moving to the next or previous idea (`onSwipe`, absent when there is none).
   */
  photo?: { beforeIsOriginal: boolean; onSwipe?: (dir: 1 | -1) => void };
  image: CanvasImage | null;
  /** The member's photo, for compare. */
  beforeFileId: string | null;
  compare: boolean;
  /** Stage line, failure panel or not-set-up note, over the bottom of the picture. */
  overlay?: ReactNode;
  empty?: ReactNode;
  /** Inside the canvas bottom edge: the concept strip. */
  below?: ReactNode;
  /** RR-4: on the picture, top right: "Compare with original" (shown in compare too, to close it). */
  corner?: ReactNode;
}) {
  const [zoom, setZoom] = useState({ scale: 1, x: 0, y: 0 });
  const [base, setBase] = useState({ scale: 1, x: 0, y: 0 });
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [aspect, setAspect] = useState<number | null>(null);
  const fileId = image?.fileId ?? null;
  // A new picture or a compare toggle starts at fit (adjusted while rendering, not in an effect).
  const [shown, setShown] = useState({ fileId, compare });
  if (shown.fileId !== fileId || shown.compare !== compare) {
    if (shown.fileId !== fileId) setAspect(null);
    setShown({ fileId, compare });
    setZoom({ scale: 1, x: 0, y: 0 });
  }

  const bound = (scale: number, x: number, y: number) => {
    const mx = ((scale - 1) * box.w) / 2;
    const my = ((scale - 1) * box.h) / 2;
    return { scale, x: Math.max(-mx, Math.min(mx, x)), y: Math.max(-my, Math.min(my, y)) };
  };

  const zoomed = zoom.scale > 1;
  const pageScroll = usePageScrollLock(zoomed && !!image && !compare);
  const pinch = Gesture.Pinch()
    .runOnJS(true)
    .onStart(() => setBase(zoom))
    .onUpdate((e) => setZoom(bound(clampZoom(base.scale * e.scale), base.x, base.y)));
  if (pageScroll) pinch.simultaneousWithExternalGesture(pageScroll);
  // At fit size a drag belongs to the page, which scrolls; zoomed in, it moves the picture.
  const pan = Gesture.Pan()
    .runOnJS(true)
    .enabled(zoomed)
    .minPointers(1)
    .maxPointers(2)
    .onStart(() => setBase(zoom))
    .onUpdate((e) => {
      if (zoom.scale <= 1) return;
      setZoom(bound(zoom.scale, base.x + e.translationX, base.y + e.translationY));
    });
  const doubleTap = Gesture.Tap()
    .runOnJS(true)
    .numberOfTaps(2)
    .onEnd(() => setZoom(zoom.scale > 1 ? { scale: 1, x: 0, y: 0 } : bound(2, 0, 0)));
  // AHS-P08.5: a swipe at fit size moves between ideas (zoomed in, one finger pans as before).
  const swipe = (direction: number, dir: 1 | -1) =>
    Gesture.Fling()
      .withTestId(dir === 1 ? 'ws-canvas-swipe-next' : 'ws-canvas-swipe-previous')
      .runOnJS(true)
      .direction(direction)
      .onEnd(() => {
        if (zoom.scale <= 1) photo?.onSwipe?.(dir);
      });
  const gesture = photo?.onSwipe
    ? Gesture.Simultaneous(
        pinch,
        pan,
        doubleTap,
        swipe(Directions.LEFT, 1),
        swipe(Directions.RIGHT, -1),
      )
    : Gesture.Simultaneous(pinch, pan, doubleTap);

  const zoomBy = (step: number) =>
    setZoom((z) => bound(clampZoom(Math.round((z.scale + step) * 2) / 2), z.x, z.y));

  return (
    <View style={s.canvas} accessibilityLabel={t('ws.canvas.label')} testID="ws-canvas">
      {!image ? (
        <View style={s.empty}>{empty}</View>
      ) : compare && beforeFileId ? (
        <View style={s.compare}>
          <BeforeAfter
            beforeId={beforeFileId}
            afterId={image.fileId}
            afterLabel={image.label}
            aspect={aspect ?? box.w / Math.max(1, box.h - space[56])}
            labels={{
              before: t('ws.compare.before'),
              after: t('ws.compare.after'),
              divider: t('ws.compare.slider'),
              showBefore: photo
                ? t(
                    photo.beforeIsOriginal
                      ? 'ws.compare.show_original'
                      : 'ws.compare.show_previous',
                  )
                : t('ws.compare.before'),
              showAfter: photo ? t('ws.compare.show_idea') : t('ws.compare.after'),
            }}
            perFrame={!!photo}
            ideaLabel={photo && image.ai ? t('ws.compare.idea_label') : undefined}
          />
        </View>
      ) : (
        <GestureDetector gesture={gesture}>
          <View
            style={s.stage}
            onLayout={(e) =>
              setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })
            }
            accessible
            accessibilityRole="image"
            accessibilityLabel={image.label}
            accessibilityActions={[
              { name: 'increment', label: t('ws.canvas.zoom_in') },
              { name: 'decrement', label: t('ws.canvas.zoom_out') },
              { name: 'activate', label: t('ws.canvas.zoom_reset') },
            ]}
            onAccessibilityAction={(e) => {
              const n = e.nativeEvent.actionName;
              if (n === 'increment') zoomBy(0.5);
              else if (n === 'decrement') zoomBy(-0.5);
              else setZoom({ scale: 1, x: 0, y: 0 });
            }}
            testID="ws-canvas-stage"
          >
            <View
              style={[
                StyleSheet.absoluteFill,
                {
                  transform: [
                    { translateX: zoom.x },
                    { translateY: zoom.y },
                    { scale: zoom.scale },
                  ],
                },
              ]}
              testID="ws-canvas-zoom"
            >
              <PrivateImage
                fileId={image.fileId}
                label={image.label}
                style={s.image}
                resizeMode="contain"
                onSize={(w, h) => setAspect(w / h)}
                states={{ failed: t('ws.canvas.image_failed'), retry: t('ws.canvas.image_retry') }}
              />
            </View>
            {image.ai ? (
              <View
                style={s.chip}
                pointerEvents="none"
                accessible
                accessibilityLabel={t('ws.canvas.ai_mark')}
              >
                <WsText variant="caption" tone="onInverse">
                  {image.chip ?? t('ws.canvas.ai_chip')}
                </WsText>
              </View>
            ) : null}
          </View>
        </GestureDetector>
      )}
      {photo && image?.ai && !compare ? (
        <View style={s.idea} testID="ws-idea-label">
          <WsText variant="caption">{t('ws.compare.idea_label')}</WsText>
          {photo.onSwipe ? (
            <WsText variant="caption" tone="secondary">
              {t('ws.compare.swipe_hint')}
            </WsText>
          ) : null}
        </View>
      ) : null}
      {image?.ai ? (
        // W1.01: under the picture, never over the burned-in tag.
        <View style={s.level}>
          <OutputLevelBadge level={1} reason={AI_PICTURE_LEVEL.output_level_reason} />
        </View>
      ) : null}
      {image && corner ? <View style={s.corner}>{corner}</View> : null}
      {overlay ? (
        <View style={[s.overlay, image && corner ? s.overlayUnderCorner : null]}>{overlay}</View>
      ) : null}
      {below ? <View style={s.below}>{below}</View> : null}
    </View>
  );
}

const s = StyleSheet.create({
  // Grows past its share when the compare view needs more room, so nothing sits on its buttons.
  canvas: { flexGrow: 1, backgroundColor: c.bgSunken, overflow: 'hidden' },
  stage: { flex: 1, overflow: 'hidden' },
  image: { width: '100%', height: '100%', backgroundColor: c.bgSunken },
  empty: { flex: 1, justifyContent: 'center', padding: space[16], gap: space[12] },
  // 05c: the page gutter, as on every other screen.
  level: { paddingHorizontal: size.gutter, paddingVertical: space[4] },
  compare: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingVertical: space[8],
    paddingHorizontal: size.gutter,
  },
  idea: { paddingHorizontal: size.gutter, paddingTop: space[4], gap: space[2] },
  chip: {
    position: 'absolute',
    top: space[8],
    left: space[8],
    paddingHorizontal: space[8],
    paddingVertical: space[2],
    borderRadius: radius.xs,
    backgroundColor: c.surfaceInverse,
  },
  corner: {
    position: 'absolute',
    top: space[8],
    right: space[8],
    borderRadius: radius.ctl,
    backgroundColor: c.surfaceCard,
  },
  overlay: { position: 'absolute', left: space[8], right: space[8], top: space[40] },
  // Clear of the corner button, which stays in use while a run goes on.
  overlayUnderCorner: { top: size.target + space[24] },
  below: { backgroundColor: c.bgSubtle },
});
