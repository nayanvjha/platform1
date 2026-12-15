import { Pressable, StyleSheet, View } from 'react-native';
import { color, radius, size, space } from '@/theme';
import { Text } from './Text';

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
  return (
    <View style={styles.row} accessibilityRole="tablist">
      {items.map((it, i) => {
        const on = it.id === value;
        return (
          <Pressable
            key={it.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`${it.label}, ${i + 1} of ${items.length}`}
            onPress={() => onChange(it.id)}
            style={[styles.seg, on && styles.on]}
          >
            <Text variant="label" tone={on ? 'primary' : 'secondary'}>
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
  seg: {
    flex: 1,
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
