import type { JourneyStep, JourneyStepKey } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { localised, useLocale } from '@/lib/i18n';
import { color, radius, size, space } from '@/theme';
import { Text } from '../Text';

/** The stage names are the contract's (`JOURNEY_STEPS`), which holds English only. */
export const STAGES = localised({
  en: {
    has: 'Has something',
    none: 'Nothing yet',
    names: {
      discover: 'Discover',
      create: 'Create',
      design: 'Design',
      specify: 'Specify and estimate',
      execute: 'Execute',
    } satisfies Record<JourneyStepKey, string>,
  },
  hi: {
    has: 'कुछ जोड़ा गया है',
    none: 'अभी कुछ नहीं',
    names: {
      discover: 'खोजें',
      create: 'बनाएँ',
      design: 'डिज़ाइन',
      specify: 'सामान और अनुमान',
      execute: 'काम',
    },
  },
});

/**
 * Prototype 10 (05c): the project's stages at a glance. A filled mark means the project holds
 * something there; there is no "current stage" and no percentage (SMC-26). At larger text the
 * stages stand one under another, so no name is cut.
 */
export function ProjectStages({ steps, testID }: { steps: JourneyStep[]; testID: string }) {
  useLocale();
  const stacked = useWindowDimensions().fontScale > 1.2;
  return (
    <View style={stacked ? styles.stack : styles.marks} testID={testID}>
      {steps.map((s) => {
        const has = s.counts.length > 0;
        const name = STAGES.names[s.key];
        return (
          <View
            key={s.key}
            style={stacked ? styles.line : styles.col}
            accessible
            accessibilityLabel={`${name}: ${has ? STAGES.has : STAGES.none}`}
            testID={`${testID}-${s.key}`}
          >
            <View style={[styles.mark, has && styles.markOn]}>
              {has ? <Icon name="check" size={size.iconSm} color={color.textOnAction} /> : null}
            </View>
            <Text
              variant="caption"
              tone={has ? 'primary' : 'tertiary'}
              style={stacked ? undefined : styles.name}
            >
              {name}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  marks: { flexDirection: 'row', gap: space[4], paddingVertical: space[8] },
  stack: { gap: space[12], paddingVertical: space[8] },
  col: { flex: 1, alignItems: 'center', gap: space[8], minWidth: 0 },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[12] },
  name: { textAlign: 'center' },
  mark: {
    width: space[24],
    height: space[24],
    borderRadius: radius.round,
    borderWidth: size.hairline,
    borderColor: color.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  markOn: { backgroundColor: color.actionPrimary, borderColor: color.actionPrimary },
});
