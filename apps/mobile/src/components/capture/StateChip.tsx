import type { MeasurementState } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { StyleSheet, View } from 'react-native';
import { color, radius, size, space, toneColor, type Tone } from '@/theme';
import { Text } from '../Text';
import { CAPTURE, STATE_CHIP } from './capture-copy';

const TONE: Record<MeasurementState, Tone> = {
  site_verified: 'success',
  calibrated: 'info',
  estimated: 'neutral',
};

/**
 * Design parity P2.10: how a size was measured (D-TB-03), as the reference draws it: "Site
 * verified" with a shield on the success fill, "Calibrated" on the info fill, "Estimated" on the
 * neutral fill. Existing tone roles only; the words carry the meaning, never the colour alone.
 */
export function StateChip({ state, testID }: { state: MeasurementState; testID?: string }) {
  const c = toneColor[TONE[state]];
  return (
    <View
      style={[styles.chip, { backgroundColor: c.bg }]}
      accessible
      accessibilityLabel={STATE_CHIP[state]}
      testID={testID ?? `state-${state}`}
    >
      {state === 'site_verified' ? (
        <Icon name="protected" size={size.iconSm} color={c.text} />
      ) : null}
      <Text variant="caption" style={[styles.text, { color: c.text }]}>
        {STATE_CHIP[state]}
      </Text>
    </View>
  );
}

/** "No size yet": a dashed outline, nothing measured. */
export function NoSizeChip({ testID }: { testID?: string }) {
  return (
    <View style={[styles.chip, styles.none]} accessible testID={testID ?? 'state-none'}>
      <Text variant="caption" tone="secondary" style={styles.text}>
        {CAPTURE.noSize}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[4],
    minHeight: size.pill,
    paddingHorizontal: space[12],
    paddingVertical: space[4],
    borderRadius: radius.ctl,
    alignSelf: 'flex-start',
  },
  none: {
    borderWidth: size.hairline,
    borderStyle: 'dashed',
    borderColor: color.borderStrong,
  },
  text: { fontWeight: '500' },
});
