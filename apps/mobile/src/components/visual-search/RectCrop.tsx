import { useRef, useState } from 'react';
import {
  Image,
  StyleSheet,
  View,
  type AccessibilityActionEvent,
  type DimensionValue,
  type GestureResponderEvent,
} from 'react-native';
import type { LookRect } from '@/lib/visual-search';
import { color, radius, size } from '@/theme';

/**
 * PT-07 crop: a free rectangle over the photo, dragged by its four 48 dp corners or moved by its
 * middle. Each handle also offers step actions to TalkBack and VoiceOver, so nothing needs a drag
 * (AC-8). The profile crop sheet has fixed shapes only, so it does not fit a piece of furniture.
 */

/** The smallest side of the rectangle, and one accessible step, as shares of the photo. */
export const MIN_SIDE = 0.1;
export const STEP = 0.05;
export type Corner = 'tl' | 'tr' | 'bl' | 'br';
export type Part = Corner | 'move';

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const round = (n: number) => Math.round(n * 10_000) / 10_000;

/** The rectangle after dragging `part` by a share of the photo; it never leaves the photo. */
export function dragRect(r: LookRect, part: Part, dx: number, dy: number): LookRect {
  if (part === 'move') {
    return {
      x: round(clamp(r.x + dx, 0, 1 - r.w)),
      y: round(clamp(r.y + dy, 0, 1 - r.h)),
      w: r.w,
      h: r.h,
    };
  }
  let left = r.x;
  let top = r.y;
  let right = r.x + r.w;
  let bottom = r.y + r.h;
  if (part === 'tl' || part === 'bl') left = clamp(left + dx, 0, right - MIN_SIDE);
  else right = clamp(right + dx, left + MIN_SIDE, 1);
  if (part === 'tl' || part === 'tr') top = clamp(top + dy, 0, bottom - MIN_SIDE);
  else bottom = clamp(bottom + dy, top + MIN_SIDE, 1);
  return { x: round(left), y: round(top), w: round(right - left), h: round(bottom - top) };
}

export const WHOLE_PHOTO: LookRect = { x: 0, y: 0, w: 1, h: 1 };
export const START_RECT: LookRect = { x: 0.1, y: 0.1, w: 0.8, h: 0.8 };

const ACTIONS = [
  { name: 'left', label: 'Move left' },
  { name: 'right', label: 'Move right' },
  { name: 'up', label: 'Move up' },
  { name: 'down', label: 'Move down' },
];
const DELTA: Record<string, [number, number]> = {
  left: [-STEP, 0],
  right: [STEP, 0],
  up: [0, -STEP],
  down: [0, STEP],
};
const NAME: Record<Part, string> = {
  tl: 'Top left corner of the area',
  tr: 'Top right corner of the area',
  bl: 'Bottom left corner of the area',
  br: 'Bottom right corner of the area',
  move: 'The chosen area',
};
const pct = (n: number) => `${n * 100}%` as DimensionValue;

interface Box {
  width: number;
  height: number;
}

function Grip({
  part,
  rect,
  box,
  onChange,
}: {
  part: Part;
  rect: LookRect;
  box: Box;
  onChange: (r: LookRect) => void;
}) {
  // Where the finger and the rectangle were when this drag began.
  const start = useRef({ rect, x: 0, y: 0 });
  const grant = (e: GestureResponderEvent) => {
    start.current = { rect, x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
  };
  const move = (e: GestureResponderEvent) => {
    const from = start.current;
    if (!box.width || !box.height) return;
    const dx = (e.nativeEvent.pageX - from.x) / box.width;
    const dy = (e.nativeEvent.pageY - from.y) / box.height;
    onChange(dragRect(from.rect, part, dx, dy));
  };
  const act = (e: AccessibilityActionEvent) => {
    const [dx, dy] = DELTA[e.nativeEvent.actionName] ?? [0, 0];
    onChange(dragRect(rect, part, dx, dy));
  };
  const corner = part === 'move' ? null : part;
  return (
    <View
      onStartShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={grant}
      onResponderMove={move}
      testID={`crop-${part}`}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={NAME[part]}
      accessibilityActions={ACTIONS}
      onAccessibilityAction={act}
      style={
        corner
          ? [
              s.handle,
              {
                left: pct(corner === 'tl' || corner === 'bl' ? rect.x : rect.x + rect.w),
                top: pct(corner === 'tl' || corner === 'tr' ? rect.y : rect.y + rect.h),
              },
            ]
          : [
              s.area,
              { left: pct(rect.x), top: pct(rect.y), width: pct(rect.w), height: pct(rect.h) },
            ]
      }
    >
      {corner ? <View style={s.dot} /> : null}
    </View>
  );
}

export function RectCrop({
  uri,
  ratio,
  rect,
  onChange,
}: {
  uri: string;
  /** The photo's width over its height. */
  ratio: number;
  rect: LookRect;
  onChange: (r: LookRect) => void;
}) {
  const [box, setBox] = useState<Box>({ width: 0, height: 0 });
  return (
    <View
      style={[s.stage, { aspectRatio: ratio }]}
      onLayout={(e) => setBox(e.nativeEvent.layout)}
      testID="look-crop"
    >
      <Image source={{ uri }} style={s.photo} accessibilityIgnoresInvertColors />
      {(['move', 'tl', 'tr', 'bl', 'br'] as const).map((part) => (
        <Grip key={part} part={part} rect={rect} box={box} onChange={onChange} />
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  stage: { width: '100%', backgroundColor: color.bgSunken },
  photo: { width: '100%', height: '100%' },
  area: { position: 'absolute', borderWidth: 2, borderColor: color.actionPrimary },
  handle: {
    position: 'absolute',
    width: size.touch,
    height: size.touch,
    marginLeft: -size.touch / 2,
    marginTop: -size.touch / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    width: size.touch / 3,
    height: size.touch / 3,
    borderRadius: radius.round,
    backgroundColor: color.actionPrimary,
    borderWidth: 2,
    borderColor: color.viewerText,
  },
});
