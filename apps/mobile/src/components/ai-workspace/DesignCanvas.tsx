/*
 * 02-SCREEN-SPECS.md section 4.1 "Canvas" (and 4.4 "Compare") on the phone: the source photo, the
 * selected concept or version through `PrivateImage` (display variant, fitted, never cropped so the
 * burned-in "Made with Tatva AI" mark stays whole), the "Tatva AI image" words on generated pictures, pinch to
 * zoom and drag to pan (1x to 4x) with `Gesture.Pinch()` and `Gesture.Pan()` composed together and
 * double tap to toggle fit and 2x, and compare with `BeforeAfter`, which zooms the same way (AI-08). Gestures follow
 * `editor/CanvasViewport.tsx` (`.runOnJS(true)`, no Reanimated).
 *
 * UX w3 (spec 09): on a phone the picture is as wide as the screen at its own shape, and nothing is
 * drawn over it. "Tatva AI image", its level and Compare sit in one line underneath.
 */

import { AI_PICTURE_LEVEL } from '@tatva/contracts';
import {
  PICTURE_FIT,
  boundZoom,
  pinchZoom,
  zoomAt,
  type PictureZoom,
  type ZoomPoint,
} from '@tatva/core';
import { HonestyLabel } from '@/components/states/StateKit';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { Directions, Gesture, GestureDetector } from 'react-native-gesture-handler';
import { BeforeAfter } from '@/components/ai/BeforeAfter';
import { OutputLevelBadge } from '@/components/ai/OutputLevelBadge';
import { PrivateImage } from '@/components/ai/PrivateImage';
import { breakpoint, size, space } from '@/theme';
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
/** The tallest shape shown whole (3:4); a taller picture is fitted inside it, never cropped. */
const TALLEST = 3 / 4;
/**
 * Compare: the zoom when the fingers landed, and where the middle of two was. Outside React state,
 * so the first move of a gesture never reads the start of the one before.
 */
class Held {
  from: PictureZoom = PICTURE_FIT;
  at: ZoomPoint = { x: 0, y: 0 };

  start(from: PictureZoom, at: ZoomPoint = this.at) {
    this.from = from;
    this.at = at;
  }
}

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
   * AHS-P08.5 (only while `ahs_photo_tools` is on): compare drawn once per frame with "Show original" (or "Show previous" when the
   * picture is compared with the version it was edited from) and "Show idea", and a swipe left or
   * right at fit size moving to the next or previous idea (`onSwipe`, absent when there is none).
   */
  photo?: { beforeIsOriginal: boolean; onSwipe?: (dir: 1 | -1) => void };
  image: CanvasImage | null;
  /** The member's photo, for compare. */
  beforeFileId: string | null;
  compare: boolean;
  /** Stage line, failure panel or not-set-up note, under the picture (on the empty canvas). */
  overlay?: ReactNode;
  empty?: ReactNode;
  /** Inside the canvas bottom edge: the concept strip. */
  below?: ReactNode;
  /** RR-4: beside the label line: "Compare with original" (shown in compare too, to close it). */
  corner?: ReactNode;
}) {
  const [zoom, setZoom] = useState({ scale: 1, x: 0, y: 0 });
  const [base, setBase] = useState({ scale: 1, x: 0, y: 0 });
  /** Compare: its own frame, which is narrower than the picture's stage. */
  const [frame, setFrame] = useState({ w: 0, h: 0 });
  const [held] = useState(() => new Held());
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [aspect, setAspect] = useState<number | null>(null);
  const { width: screen } = useWindowDimensions();
  const phone = screen < breakpoint.md;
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
  const pageScroll = usePageScrollLock(zoomed && !!image);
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

  // AI-08 FR-2: the same zoom in compare, about the fingers, for both pictures at once.
  const comparePinch = Gesture.Pinch()
    .withTestId('before-after-pinch')
    .runOnJS(true)
    .onStart((e) => held.start(zoom, { x: e.focalX, y: e.focalY }))
    .onUpdate((e) =>
      setZoom(pinchZoom(held.from, frame, held.at, { x: e.focalX, y: e.focalY }, e.scale)),
    );
  const compareZoomBy = (step: number) =>
    setZoom((z) => zoomAt(z, frame, { x: frame.w / 2, y: frame.h / 2 }, z.scale + step));
  if (pageScroll) comparePinch.simultaneousWithExternalGesture(pageScroll);

  const zoomBy = (step: number) =>
    setZoom((z) => bound(clampZoom(Math.round((z.scale + step) * 2) / 2), z.x, z.y));

  return (
    <View style={s.canvas} testID="ws-canvas">
      {!image ? (
        <View style={s.empty}>{empty}</View>
      ) : compare && beforeFileId ? (
        <View style={s.compare}>
          <BeforeAfter
            captioned
            beforeId={beforeFileId}
            afterId={image.fileId}
            afterLabel={image.label}
            aspect={aspect ?? (box.h > 0 ? box.w / box.h : 1)}
            zoom={{
              ...zoom,
              pinch: comparePinch,
              onPanStart: () => held.start(zoom),
              onPan: (dx, dy) =>
                setZoom(boundZoom({ ...zoom, x: held.from.x + dx, y: held.from.y + dy }, frame)),
              onToggle: (x, y) =>
                setZoom(zoomed ? PICTURE_FIT : zoomAt(PICTURE_FIT, frame, { x, y }, 2)),
              onSize: (w, h) => setFrame({ w, h }),
              actions: [
                { name: 'zoom_in', label: t('ws.canvas.zoom_in'), run: () => compareZoomBy(0.5) },
                {
                  name: 'zoom_out',
                  label: t('ws.canvas.zoom_out'),
                  run: () => compareZoomBy(-0.5),
                },
                {
                  name: 'zoom_reset',
                  label: t('ws.canvas.zoom_reset'),
                  run: () => setZoom(PICTURE_FIT),
                },
              ],
            }}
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
          />
        </View>
      ) : (
        <GestureDetector gesture={gesture}>
          <View
            style={phone ? [s.stageWide, { aspectRatio: Math.max(TALLEST, aspect ?? 1) }] : s.stage}
            onLayout={(e) =>
              setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })
            }
            accessible
            accessibilityRole="image"
            accessibilityLabel={image.label}
            accessibilityHint={photo?.onSwipe ? t('ws.compare.swipe_hint') : undefined}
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
                spokenByParent
                onSize={(w, h) => setAspect(w / h)}
                states={{ failed: t('ws.canvas.image_failed'), retry: t('ws.canvas.image_retry') }}
              />
            </View>
          </View>
        </GestureDetector>
      )}
      {image && (image.ai || corner) ? (
        <View style={s.lines} testID="ws-canvas-line">
          <View style={s.line}>
            <View style={s.words}>
              {image.ai ? (
                <View accessible accessibilityLabel={t('ws.canvas.ai_mark')}>
                  <WsText variant="label">{image.chip ?? t('ws.canvas.ai_chip')}</WsText>
                </View>
              ) : null}
            </View>
            {corner}
          </View>
          {/* Under the buttons, at full width: beside them the label broke inside its words. */}
          {image.ai ? (
            <View style={s.honest}>
              {/* AI-Q10: the one honesty label, on every version and result. */}
              <HonestyLabel kind="ai_concept" />
              {/* W1.01: under the picture, never over the burned-in tag. */}
              <OutputLevelBadge level={1} reason={AI_PICTURE_LEVEL.output_level_reason} quiet />
            </View>
          ) : null}
        </View>
      ) : null}
      {overlay ? <View style={image ? s.under : s.overlay}>{overlay}</View> : null}
      {below ? <View style={s.below}>{below}</View> : null}
    </View>
  );
}

const s = StyleSheet.create({
  // Grows past its share when the compare view needs more room, so nothing sits on its buttons.
  canvas: { flexGrow: 1, backgroundColor: c.bgPage, overflow: 'hidden' },
  stage: { flex: 1, overflow: 'hidden' },
  stageWide: { width: '100%', overflow: 'hidden' },
  image: { width: '100%', height: '100%', backgroundColor: c.bgSunken },
  empty: { flex: 1, justifyContent: 'center', padding: space[16], gap: space[12] },
  compare: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingVertical: space[8],
    paddingHorizontal: size.gutter,
  },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[8],
    paddingLeft: size.gutter,
    paddingRight: space[4],
  },
  lines: { paddingTop: space[8] },
  honest: { alignItems: 'flex-start', paddingHorizontal: size.gutter },
  words: { flex: 1 },
  overlay: { position: 'absolute', left: space[8], right: space[8], top: space[40] },
  under: { paddingHorizontal: size.gutter, paddingTop: space[8] },
  below: { paddingTop: space[4] },
});
