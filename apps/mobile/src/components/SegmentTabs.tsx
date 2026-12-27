import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { color, radius, size, space } from '@/theme';
import { Text } from './Text';

const WRAP_SCALE = 1.5;

/** A segmented control exposed as tabs (prompt 61.1): "Boards, 2 of 2" to a screen reader. */
export function SegmentTabs<T extends string>({
  items,
  value,
  onChange,
}: {
  items: readonly { id: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  // Five words do not fit one line in large text, so they take a second one (UX-06 FR-1).
  const { fontScale } = useWindowDimensions();
  const wraps = items.length > 4 && fontScale >= WRAP_SCALE;
  return (
    <View style={[styles.row, wraps && styles.wraps]} accessibilityRole="tablist">
      {items.map((it, i) => {
        const on = it.id === value;
        return (
          <Pressable
            key={it.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`${it.label}, ${i + 1} of ${items.length}`}
            onPress={() => onChange(it.id)}
            // 44 high, topped up to 48 from the row's own padding.
            hitSlop={{ top: space[2], bottom: space[2] }}
            style={[styles.seg, on && styles.on]}
          >
            <Text
              variant="label"
              tone={on ? 'primary' : 'secondary'}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.75}
            >
              {it.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: space[4],
    padding: space[4],
    borderRadius: radius.ctl,
    backgroundColor: color.bgSubtle,
  },
  wraps: { flexWrap: 'wrap' },
  // Each takes the width its word needs, then shares what is left: equal widths broke "Collections".
  seg: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 'auto',
    minHeight: size.target,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.ctl,
  },
  on: {
    backgroundColor: color.bgPage,
    borderWidth: size.hairline,
    borderColor: color.borderDefault,
  },
});
