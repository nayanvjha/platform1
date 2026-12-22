import { OUTPUT_LEVEL_HINTS, OUTPUT_LEVEL_LABELS, type OutputLevel } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { color, radius, size, space } from '@/theme';
import { Text } from '../Text';

/**
 * Scenario 2 W1.01: the one output level badge on the phone, beside AITag. Words first ("Level 1:
 * Visual idea only"); a tap shows what the level proves and what it does not. The level is never
 * chosen here: callers pass the server's value or the shared `outputLevel` rule's. Nothing renders
 * without a level, so a loading screen never shows a wrong one. It sits under the picture and wraps,
 * so it never covers the burned-in tag.
 */
export function OutputLevelBadge({
  level,
  reason,
  quiet = false,
}: {
  level: OutputLevel | null | undefined;
  reason?: string | null;
  /** UX w3: plain caption words instead of a chip, for the one label line under a design. */
  quiet?: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (level == null) return null;
  const label = OUTPUT_LEVEL_LABELS[level];
  return (
    <View style={styles.wrap} testID={`output-level-${level}`}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded: open }}
        accessibilityHint="Shows what this level means"
        onPress={() => setOpen((o) => !o)}
        hitSlop={quiet ? undefined : space[8]}
        style={quiet ? styles.quiet : styles.chip}
      >
        <Text variant="caption" tone={quiet ? 'secondary' : undefined}>
          {label}
        </Text>
        {quiet ? (
          <Icon
            name={open ? 'chevron-up' : 'chevron-down'}
            size={size.iconSm}
            color={color.textSecondary}
          />
        ) : null}
      </Pressable>
      {open ? (
        <Text variant="caption" style={styles.hint}>
          {OUTPUT_LEVEL_HINTS[level]}
          {reason ? ` (${reason})` : ''}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: 'flex-start', maxWidth: '100%', gap: space[4] },
  chip: {
    minHeight: size.tag,
    justifyContent: 'center',
    paddingHorizontal: size.tagPadX,
    borderRadius: radius.ctl,
    backgroundColor: color.surfaceRaised,
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
  },
  quiet: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[4],
    // A whole target: `hitSlop` cannot reach past the wrapper, which hugs this row.
    minHeight: size.target,
  },
  hint: { color: color.textSecondary },
});
