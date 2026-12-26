import { useEffect, useMemo, useState } from 'react';
import {
  Animated,
  Image,
  Pressable,
  StyleSheet,
  View,
  type ImageSourcePropType,
  type StyleProp,
  type ImageStyle,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { Icon } from '@tatva/icons/native';
import { Button } from '@/components/Button';
import { Tag } from '@/components/Display';
import { Text } from '@/components/Text';
import { color, elevation, radius, size, space } from '@/theme';
import { PrivateImage } from './PrivateImage';
import { VERSIONS } from './redesign-copy';

const STEP = 10;
const HANDLE = space[40];
const clamp = (n: number) => Math.max(0, Math.min(100, n));
const atEdge = (n: number) => n === 0 || n === 100;

/**
 * The divider's live position, outside React state so the gesture callbacks always read the newest
 * width and a drag never renders. `onRest` hears of it only at an edge or when the finger lifts.
 */
class DividerInput {
  readonly at = new Animated.Value(50);
  private pos = 50;
  private width = 0;

  constructor(private readonly onRest: (pos: number) => void) {}

  /** Hands the value to the native side, so each later `setValue` skips React and layout. */
  goNative() {
    Animated.timing(this.at, { toValue: this.pos, duration: 0, useNativeDriver: true }).start();
  }

  resize(width: number) {
    this.width = width;
  }

  follow(x: number) {
    if (this.width <= 0) return;
    const before = this.pos;
    this.pos = clamp((x / this.width) * 100);
    this.at.setValue(this.pos);
    // The words over the picture come and go only as an edge is reached or left.
    if (atEdge(before) !== atEdge(this.pos)) this.rest();
  }

  goTo(next: number) {
    this.pos = next;
    this.at.setValue(next);
    this.rest();
  }

  rest() {
    this.onRest(this.pos);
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
 * AHS-P08.5: `ideaLabel` is a line under the picture that stays whatever the divider shows
 * ("Tatva AI visual idea").
 *
 * AI-08 AC-2 (measured on the RMX3782, 26 Dec 2026: 24 frames a second in whole-percent steps): a
 * drag moves native transforms only. Nothing is laid out or rendered again until the finger lifts,
 * when the resting place goes into state for the screen reader's value.
 *
 * UX w2-home (05c, approved prototype 1, opt in): `captioned` keeps the photograph clean. Nothing
 * is written over it, before is on the left, a round handle marks the divider, and the two words
 * under the picture are the "Show before" and "Show after" buttons.
 */
export function BeforeAfter({
  beforeId,
  afterId,
  sample,
  afterLabel,
  aspect = 4 / 3,
  labels,
  ideaLabel,
  captioned = false,
}: {
  /** 05c: words under the photo instead of tags over it, before on the left. */
  captioned?: boolean;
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
  /** Where the divider rests, in percent. While a finger drags, only `input.at` moves. */
  const [pos, setPos] = useState(50);
  const [width, setWidth] = useState(0);
  const [input] = useState(() => new DividerInput(setPos));
  useEffect(() => input.goNative(), [input]);
  const move = useMemo(() => {
    const x = (from: number, to: number) => ({
      transform: [
        { translateX: input.at.interpolate({ inputRange: [0, 100], outputRange: [from, to] }) },
      ],
    });
    // The clip slides in from the left while its picture slides back, so the picture stands still.
    return { clip: x(-width, 0), picture: x(width, 0), line: x(0, width) };
  }, [input, width]);
  const words = labels ?? {
    before: VERSIONS.before,
    after: VERSIONS.afterTag,
    divider: VERSIONS.divider,
    showBefore: VERSIONS.showBefore,
    showAfter: VERSIONS.showAfter,
  };
  const drag = Gesture.Pan()
    .withTestId('before-after-drag')
    .runOnJS(true)
    .activeOffsetX([-4, 4])
    .failOffsetY([-12, 12])
    .onBegin((e) => input.follow(e.x))
    .onUpdate((e) => input.follow(e.x))
    .onFinalize(() => input.rest());
  const tap = Gesture.Tap()
    .runOnJS(true)
    .onEnd((e) => {
      input.follow(e.x);
      input.rest();
    });

  // The clipped picture grows from the left: the design by default, the before photo when captioned.
  const under = captioned
    ? { id: afterId, source: sample?.after, label: afterLabel }
    : { id: beforeId, source: sample?.before, label: words.before };
  const over = captioned
    ? { id: beforeId, source: sample?.before, label: words.before }
    : { id: afterId, source: sample?.after, label: afterLabel };
  const designShown = Math.round(captioned ? 100 - pos : pos);
  const showDesign = (shown: number) => input.goTo(captioned ? 100 - shown : shown);

  return (
    <View style={s.wrap}>
      <GestureDetector gesture={Gesture.Exclusive(drag, tap)}>
        <View
          style={[s.frame, { aspectRatio: aspect }]}
          onLayout={(e) => {
            input.resize(e.nativeEvent.layout.width);
            setWidth(e.nativeEvent.layout.width);
          }}
          // One sentence for the photo; without it a screen reader runs the two picture names together.
          accessibilityLabel={
            captioned ? `${words.before}, ${words.after}. ${afterLabel}` : undefined
          }
          testID="before-after-frame"
        >
          <Picture
            id={under.id}
            source={under.source}
            // A bundled picture is sized like the after one, so the two line up under the divider.
            style={sample ? [s.at0, s.full, { width }] : StyleSheet.absoluteFill}
            label={under.label}
          />
          <Animated.View
            style={[s.clip, move.clip]}
            testID="before-after-clip"
            accessibilityElementsHidden={pos === 0}
            importantForAccessibility={pos === 0 ? 'no-hide-descendants' : 'auto'}
          >
            <Animated.View style={[s.full, { width }, move.picture]}>
              <Picture
                id={over.id}
                source={over.source}
                style={[s.full, { width }]}
                label={over.label}
              />
            </Animated.View>
          </Animated.View>
          <Animated.View
            // As wide as a touch target, so a screen reader's focus ring shows round it; the line is inside.
            style={[s.dividerTarget, move.line]}
            testID="before-after-divider"
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={words.divider}
            accessibilityValue={{
              min: 0,
              max: 100,
              now: designShown,
              text: VERSIONS.dividerValue(designShown),
            }}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={(e) =>
              showDesign(
                clamp(designShown + (e.nativeEvent.actionName === 'increment' ? STEP : -STEP)),
              )
            }
          >
            <View style={[s.divider, captioned && s.dividerQuiet]} />
          </Animated.View>
          {captioned ? (
            <Animated.View
              style={[s.handle, elevation.soft, move.line]}
              pointerEvents="none"
              testID="before-after-handle"
            >
              <Icon name="swap" size={size.iconMd} color={color.textPrimary} />
            </Animated.View>
          ) : null}
          {/* AI-08 (found on the phone, 20 Dec): each tag shows only while its picture shows, so
              "Show original" never leaves "After" over the original. */}
          {!captioned && pos > 0 ? (
            <View style={[s.corner, s.left]} pointerEvents="none" testID="before-after-tag-after">
              <Tag label={words.after} />
            </View>
          ) : null}
          {!captioned && pos < 100 ? (
            <View style={[s.corner, s.right]} pointerEvents="none" testID="before-after-tag-before">
              <Tag label={labels ? words.before : VERSIONS.beforeTag} />
            </View>
          ) : null}
        </View>
      </GestureDetector>
      {captioned ? (
        <View style={s.captions}>
          <CaptionButton
            label={words.before}
            name={words.showBefore}
            onPress={() => showDesign(0)}
          />
          <CaptionButton
            end
            label={words.after}
            name={words.showAfter}
            onPress={() => showDesign(100)}
          />
        </View>
      ) : null}
      {ideaLabel ? (
        <Text
          variant="caption"
          tone={captioned ? 'tertiary' : undefined}
          testID="before-after-idea-label"
        >
          {ideaLabel}
        </Text>
      ) : null}
      {captioned ? null : (
        <View style={s.buttons}>
          <Button
            label={words.showBefore}
            variant="tertiary"
            size="sm"
            fullWidth={false}
            onPress={() => input.goTo(0)}
          />
          <Button
            label={words.showAfter}
            variant="tertiary"
            size="sm"
            fullWidth={false}
            onPress={() => input.goTo(100)}
          />
        </View>
      )}
    </View>
  );
}

/** The word under one side of a captioned photo; pressing it shows that side whole. */
function CaptionButton({
  end = false,
  label,
  name,
  onPress,
}: {
  /** Flush with the right edge of the photo. */
  end?: boolean;
  label: string;
  name: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      onPress={onPress}
      // Drawn at 44, touched at 48.
      hitSlop={space[2]}
      style={({ pressed }) => [s.caption, end && s.captionEnd, pressed && s.pressed]}
    >
      <Text variant="small" tone="secondary" style={end && s.captionEndText}>
        {label}
      </Text>
    </Pressable>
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
  clip: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, overflow: 'hidden' },
  full: { height: '100%' },
  at0: { position: 'absolute', top: 0, left: 0 },
  dividerTarget: {
    position: 'absolute',
    top: 0,
    left: 0,
    bottom: 0,
    width: size.target,
    marginLeft: -size.target / 2,
    alignItems: 'center',
  },
  divider: { flex: 1, width: space[4], backgroundColor: color.actionPrimary },
  dividerQuiet: { width: space[2], backgroundColor: color.surfaceCard },
  handle: {
    position: 'absolute',
    top: '50%',
    left: 0,
    width: HANDLE,
    height: HANDLE,
    marginTop: -HANDLE / 2,
    marginLeft: -HANDLE / 2,
    borderRadius: radius.round,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.surfaceCard,
  },
  captions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: space[16],
    marginTop: -space[8],
  },
  // Version names run to 60 characters: each side wraps in its own half instead of colliding.
  caption: {
    flexShrink: 1,
    minHeight: size.target,
    minWidth: size.target,
    justifyContent: 'center',
  },
  captionEnd: { alignItems: 'flex-end' },
  captionEndText: { textAlign: 'right' },
  pressed: { opacity: 0.6 },
  corner: { position: 'absolute', top: space[8] },
  left: { left: space[8] },
  right: { right: space[8] },
  buttons: { flexDirection: 'row', gap: space[8] },
});
