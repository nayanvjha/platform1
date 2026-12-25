import { DECLARED_AI_COPY, type DeclaredAi } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { color, radius, size, space } from '@/theme';
import { BottomSheet } from '../Overlays';
import { Text } from '../Text';

/**
 * SMC-07 C (OD-15): what a picture's own file says about AI. A press opens one line that says whose
 * words they are. Nothing is drawn when the file said nothing: silence is not a claim that none was used.
 */
export function DeclaredAiChip({ value }: { value: DeclaredAi | null | undefined }) {
  const [open, setOpen] = useState(false);
  if (!value) return null;
  const copy = DECLARED_AI_COPY[value];
  return (
    <>
      <Pressable
        hitSlop={space[2]}
        accessibilityRole="button"
        accessibilityLabel={copy.label}
        accessibilityHint="Says where this comes from"
        onPress={() => setOpen(true)}
        style={styles.chip}
        testID="declared-ai"
      >
        <Icon name="ai" size={size.iconSm} color={color.textPrimary} />
        <Text variant="small" style={styles.words}>
          {copy.label}
        </Text>
      </Pressable>
      <BottomSheet visible={open} onClose={() => setOpen(false)} title={copy.label}>
        <Text variant="body">{copy.hint}</Text>
      </BottomSheet>
    </>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: space[4],
    minHeight: size.target,
    paddingHorizontal: size.tagPadX,
    borderRadius: radius.ctl,
    backgroundColor: color.surfaceRaised,
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
  },
  words: { flexShrink: 1 },
});
