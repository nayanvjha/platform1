import {
  JOURNEY_STAGE_LABEL,
  JOURNEY_STATE_WORD,
  JOURNEY_WORDS as W,
  type JourneyStage,
  type JourneyStageState,
  type ProjectRef,
} from '@tatva/contracts';
import { Icon, type IconName } from '@tatva/icons/native';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { color, size, space } from '@/theme';
import { Button } from '../Button';
import { Text } from '../Text';

const ICON: Record<JourneyStageState, IconName> = {
  done: 'status-success',
  current: 'arrow-right',
  todo: 'status-not-started',
  skipped: 'minus',
};
const INK: Record<JourneyStageState, string> = {
  done: color.successText,
  current: color.textPrimary,
  todo: color.textTertiary,
  skipped: color.textTertiary,
};
/** From this width the steps stand side by side. */
const ROW_FROM = 768;

/**
 * INT-07 FR-3 (switch `mvx_brain_panel`): the seven steps of a home project, each with its state in
 * words and what was counted. The current one is open with its one action (`next`, the Home card's
 * own step). A list on the phone, a row on a tablet.
 */
export function JourneyStepper({
  stages,
  canSkip,
  busy,
  next,
  onOpen,
  onMark,
}: {
  stages: readonly JourneyStage[];
  canSkip: boolean;
  busy: boolean;
  next: ReactNode;
  onOpen: (ref: ProjectRef) => void;
  onMark: (stage: JourneyStage, needed: boolean) => void;
}) {
  const wide = useWindowDimensions().width >= ROW_FROM;
  const current = stages.find((s) => s.state === 'current');
  const mark = (s: JourneyStage) => {
    if (!canSkip || s.state === 'done') return null;
    const name = JOURNEY_STAGE_LABEL[s.key];
    const skipped = s.state === 'skipped';
    return (
      <Button
        label={skipped ? W.needed : W.notNeeded}
        accessibilityLabel={skipped ? W.neededFor(name) : W.notNeededFor(name)}
        variant="tertiary"
        size="md"
        fullWidth={false}
        disabled={busy}
        onPress={() => onMark(s, skipped)}
        testID={`stage-mark-${s.key}`}
      />
    );
  };
  return (
    <View style={styles.block} testID="journey-stepper">
      <Text variant="title2" accessibilityRole="header">
        {W.title}
      </Text>
      <View style={wide ? styles.row : undefined} accessibilityRole="list">
        {stages.map((s, i) => {
          const name = JOURNEY_STAGE_LABEL[s.key];
          const now = s.state === 'current';
          const link = s.link;
          return (
            <View key={s.key} style={wide ? styles.column : styles.step}>
              <Pressable
                accessible
                accessibilityRole={link ? 'button' : undefined}
                accessibilityLabel={[
                  W.step(i + 1, stages.length, name, now ? 'current' : JOURNEY_STATE_WORD[s.state]),
                  ...s.counts,
                ].join(', ')}
                disabled={!link}
                onPress={link ? () => onOpen(link) : undefined}
                style={styles.head}
                testID={`stage-${s.key}`}
              >
                <Icon name={ICON[s.state]} size={size.iconMd} color={INK[s.state]} />
                <View style={styles.words}>
                  <Text variant={now ? 'title3' : 'label'}>{name}</Text>
                  <Text variant="small" tone="secondary">
                    {[JOURNEY_STATE_WORD[s.state], ...s.counts].join('. ')}
                  </Text>
                </View>
              </Pressable>
              {now && !wide ? (
                <View style={styles.open}>
                  {next}
                  {mark(s)}
                </View>
              ) : s.state === 'skipped' || (wide && now) ? (
                mark(s)
              ) : null}
            </View>
          );
        })}
      </View>
      {wide && current ? next : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: space[8] },
  row: { flexDirection: 'row', gap: space[12] },
  column: { flex: 1, minWidth: 0 },
  step: { borderTopWidth: size.hairline, borderTopColor: color.borderSubtle },
  head: {
    minHeight: space[48] + space[8],
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    paddingVertical: space[8],
  },
  words: { flex: 1, minWidth: 0, gap: space[2] },
  open: { gap: space[8], paddingBottom: space[12] },
});
