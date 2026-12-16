import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { PrivateImage } from '@/components/ai/PrivateImage';
import { color, size, space } from '@/theme';

/** The exact drawing and the picture in the same frame, with a line to drag between them. */
export function CompareSlider({
  leftId,
  rightId,
  leftLabel,
  rightLabel,
  label,
  states,
}: {
  leftId: string;
  rightId: string;
  leftLabel: string;
  rightLabel: string;
  label: string;
  /** What the drawing's side says when it cannot load: it must never pass for the picture. */
  states: { failed: string; retry: string };
}) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [at, setAt] = useState(0.5);
  const from = useRef({ at: 0.5, x: 0 });
  const move = (v: number) => setAt(Math.max(0.02, Math.min(0.98, v)));
  const x = box.w * at;
  return (
    <View
      style={s.fill}
      onLayout={(e) => {
        const { width: w, height: h } = e.nativeEvent.layout;
        setBox({ w, h });
      }}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round((1 - at) * 100) }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) =>
        move(at + (e.nativeEvent.actionName === 'increment' ? -0.1 : 0.1))
      }
      testID="compare-slider"
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(e) => {
        from.current = { at, x: e.nativeEvent.pageX };
      }}
      onResponderMove={(e) => {
        if (box.w) move(from.current.at + (e.nativeEvent.pageX - from.current.x) / box.w);
      }}
    >
      <PrivateImage fileId={rightId} style={StyleSheet.absoluteFill} label={rightLabel} />
      <View style={[s.left, { width: x }]}>
        <PrivateImage
          fileId={leftId}
          style={[s.ground, { width: box.w, height: box.h }]}
          label={leftLabel}
          states={states}
        />
      </View>
      <View style={[s.line, { left: x - space[2] / 2 }]} pointerEvents="none">
        <View style={s.grip} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  fill: { flex: 1 },
  ground: { backgroundColor: color.bgSunken },
  left: { position: 'absolute', left: 0, top: 0, bottom: 0, overflow: 'hidden' },
  line: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: space[2],
    backgroundColor: color.bgPage,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grip: {
    width: size.iconLg,
    height: size.target,
    borderRadius: size.iconLg,
    backgroundColor: color.bgPage,
    borderWidth: size.hairline,
    borderColor: color.borderStrong,
  },
});
