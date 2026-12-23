import { Pressable, StyleSheet, View } from 'react-native';
import { color, radius, size, space } from '@/theme';
import { Text } from '../../Text';

/** The smallest thing to tap on the moodboard sheets: 48 dp (the Android size, above the kit's 44). */
export const TAP = space[48];

/** One choice out of a few, wrapping onto lines, each a 48 dp radio button. */
export function Chips<T extends string | number>({
  items,
  value,
  onChange,
  label,
  disabled = false,
}: {
  items: readonly (readonly [T, string])[];
  value: T | null;
  onChange: (v: T) => void;
  /** What is being chosen, for a screen reader. */
  label: string;
  disabled?: boolean;
}) {
  return (
    <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {items.map(([id, words]) => {
        const on = id === value;
        return (
          <Pressable
            key={id}
            accessibilityRole="radio"
            accessibilityState={{ checked: on, disabled }}
            accessibilityLabel={words}
            disabled={disabled}
            onPress={() => onChange(id)}
            style={({ pressed }) => [
              styles.chip,
              on && styles.on,
              pressed && !on && styles.pressed,
            ]}
          >
            <Text
              variant="label"
              style={{
                color: disabled
                  ? color.textDisabled
                  : on
                    ? color.selectedText
                    : color.textSecondary,
              }}
            >
              {words}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  chip: {
    minHeight: TAP,
    minWidth: TAP,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: size.chipPadX,
    paddingVertical: space[8],
    borderRadius: radius.ctl,
    borderWidth: size.hairline,
    borderColor: color.borderDefault,
    backgroundColor: color.surfaceRaised,
  },
  on: { backgroundColor: color.selectedBg, borderColor: color.selectedBg },
  pressed: { borderColor: color.borderStrong },
});
