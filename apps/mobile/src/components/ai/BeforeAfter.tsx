import { useEffect, useLayoutEffect, useState } from 'react';
import {
  Image,
  StyleSheet,
  View,
  type ImageSourcePropType,
  type StyleProp,
  type ImageStyle,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { Button } from '@/components/Button';
import { Tag } from '@/components/Display';
import { Text } from '@/components/Text';
import { color, radius, space } from '@/theme';
import { PrivateImage } from './PrivateImage';
import { VERSIONS } from './redesign-copy';

const STEP = 10;
const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

/**
 * AHS-P08.5: the touch side of the divider, outside React state (the `MaskEditor` `MaskInput`
 * pattern). With `perFrame` a drag only records the newest position and one animation frame
 * draws it; without it every touch moves the divider at once, as before.
 */
export class DividerInput {
  private width = 0;
  private perFrame = false;
  private pending: number | null = null;
  private frame: number | null = null;

  constructor(private readonly onPos: (pos: number) => void) {}

  private flush = () => {
    this.frame = null;
    if (this.pending !== null) this.onPos(this.pending);
    this.pending = null;
  };

  sync(perFrame: boolean) {
    this.perFrame = perFrame;
  }

  resize(width: number) {
    this.width = width;
  }

  follow(x: number) {
    if (this.width <= 0) return;
    const next = clamp((x / this.width) * 100);
    if (!this.perFrame) return this.onPos(next);
    this.pending = next;
    this.frame ??= requestAnimationFrame(this.flush);
  }

  dispose() {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    this.pending = null;
  }
}

export interface BeforeAfterLabels {
  before: string;
  after: string;
  divider: string;
  showBefore: string;
  showAfter: string;
}

/**
 * EC-011 before and after (spec 6.5, EC-R-07): the design over the person's photo with a divider
 * that starts in the middle and follows a drag. The accessible route is the two buttons "Show
 * before" and "Show after", and the divider itself is an adjustable control (swipe up or down with a
 * screen reader moves it by a tenth). Both images come through the owner's private file link.
 *
 * ARD 04B: the frame takes the image's own aspect ratio (4:3 when not given), the divider drag is a
 * gesture-handler `Pan` (horizontal only, so it no longer fights the page scroll), and the
 * workspace passes its own words. Existing callers pass nothing new and see no change.
 *
 * AHS-P08.5 (the photo tools on the phone, opt in): `perFrame` draws the divider at most once per
 * animation frame while a finger drags it (the drag only records the newest position, the
 * `MaskEditor` pattern; no Reanimated), and `ideaLabel` is a line under the picture that stays
 * whatever the divider shows ("Tatva AI visual idea").
 */
export function BeforeAfter({
  beforeId,
  afterId,
  sample,
  afterLabel,
  aspect = 4 / 3,
  labels,
  perFrame = false,
  ideaLabel,
}: {
  /** AHS-P08.5: draw the dragged divider once per animation frame (not once per touch event). */
  perFrame?: boolean;
  /** AHS-P08.5: the always visible line under the picture. */
  ideaLabel?: string;
  /** The owner's private files; or `sample` for the bundled sample pair (05c landing). */
  beforeId?: string;
  afterId?: string;
  /** Tatva-owned pictures bundled with the app, shown instead of private files. */
  sample?: { before: ImageSourcePropType; after: ImageSourcePropType };
  afterLabel: string;
  /** Width over height of the picture. */
  aspect?: number;
  labels?: BeforeAfterLabels;
}) {
  const [pos, setPos] = useState(50);
  const [width, setWidth] = useState(0);
  const words = labels ?? {
    before: VERSIONS.before,
    after: VERSIONS.afterTag,
    divider: VERSIONS.divider,
    showBefore: VERSIONS.showBefore,
    showAfter: VERSIONS.showAfter,
  };
  // AHS-P08.5: the dragged divider lives in one input object (not React state), so the gesture
  // callbacks always see the newest width and the screen draws at most once per frame.
  const [input] = useState(() => new DividerInput(setPos));
  useLayoutEffect(() => {
    input.sync(perFrame);
  });
  useEffect(() => () => input.dispose(), [input]);
  const follow = (x: number) => input.follow(x);
  const drag = Gesture.Pan()
    .withTestId('before-after-drag')
    .runOnJS(true)
    .activeOffsetX([-4, 4])
    .failOffsetY([-12, 12])
    .onBegin((e) => follow(e.x))
    .onUpdate((e) => follow(e.x));
  const tap = Gesture.Tap()
    .runOnJS(true)
    .onEnd((e) => follow(e.x));

  return (
    <View style={s.wrap}>
      <GestureDetector gesture={Gesture.Exclusive(drag, tap)}>
        <View
          style={[s.frame, { aspectRatio: aspect }]}
          onLayout={(e) => {
            input.resize(e.nativeEvent.layout.width);
            setWidth(e.nativeEvent.layout.width);
          }}
          testID="before-after-frame"
        >
          <Picture
            id={beforeId}
            source={sample?.before}
            // A bundled picture is sized like the after one, so the two line up under the divider.
            style={sample ? [s.at0, s.full, { width }] : StyleSheet.absoluteFill}
            label={words.before}
          />
          <View
            style={[s.clip, { width: `${pos}%` }]}
            accessibilityElementsHidden={pos === 0}
            importantForAccessibility={pos === 0 ? 'no-hide-descendants' : 'auto'}
          >
            <Picture
              id={afterId}
              source={sample?.after}
              style={[s.full, { width }]}
              label={afterLabel}
            />
          </View>
          <View
            style={[s.divider, { left: `${pos}%` }]}
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={words.divider}
            accessibilityValue={{ min: 0, max: 100, now: pos, text: VERSIONS.dividerValue(pos) }}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={(e) =>
              setPos((p) => clamp(p + (e.nativeEvent.actionName === 'increment' ? STEP : -STEP)))
            }
          />
          {/* AI-08 (found on the phone, 20 Dec): each tag shows only while its picture shows, so
              "Show original" never leaves "After" over the original. */}
          {pos > 0 ? (
            <View style={[s.corner, s.left]} pointerEvents="none" testID="before-after-tag-after">
              <Tag label={words.after} />
            </View>
          ) : null}
          {pos < 100 ? (
            <View style={[s.corner, s.right]} pointerEvents="none" testID="before-after-tag-before">
              <Tag label={labels ? words.before : VERSIONS.beforeTag} />
            </View>
          ) : null}
        </View>
      </GestureDetector>
      {ideaLabel ? (
        <Text variant="caption" testID="before-after-idea-label">
          {ideaLabel}
        </Text>
      ) : null}
      <View style={s.buttons}>
        <Button
          label={words.showBefore}
          variant="tertiary"
          size="sm"
          fullWidth={false}
          onPress={() => setPos(0)}
        />
        <Button
          label={words.showAfter}
          variant="tertiary"
          size="sm"
          fullWidth={false}
          onPress={() => setPos(100)}
        />
      </View>
    </View>
  );
}

/** A private file, or a bundled picture. */
function Picture({
  id,
  source,
  style,
  label,
}: {
  id?: string;
  source?: ImageSourcePropType;
  style: StyleProp<ImageStyle>;
  label: string;
}) {
  if (source)
    return (
      <Image
        source={source}
        style={style}
        resizeMode="cover"
        accessibilityLabel={label}
        accessibilityIgnoresInvertColors
      />
    );
  return id ? <PrivateImage fileId={id} style={style} label={label} /> : null;
}

const s = StyleSheet.create({
  wrap: { gap: space[8] },
  frame: {
    width: '100%',
    borderRadius: radius.img,
    overflow: 'hidden',
    backgroundColor: color.bgSunken,
  },
  clip: { position: 'absolute', top: 0, bottom: 0, left: 0, overflow: 'hidden' },
  full: { height: '100%' },
  at0: { position: 'absolute', top: 0, left: 0 },
  divider: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: space[4],
    marginLeft: -space[2],
    backgroundColor: color.actionPrimary,
  },
  corner: { position: 'absolute', top: space[8] },
  left: { left: space[8] },
  right: { right: space[8] },
  buttons: { flexDirection: 'row', gap: space[8] },
});
