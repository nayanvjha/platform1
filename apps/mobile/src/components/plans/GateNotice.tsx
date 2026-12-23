import { PLAN_GATE_COPY, type PlanGateRefusal } from '@tatva/contracts';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Text } from '@/components/Text';
import { color, radius, size, space } from '@/theme';

/**
 * PS-05 (FR-5, section 6) on the phone: "Fix these first". At most 5 blockers in the findings' own
 * words, how many more, and the way to the Checks list of the plan, where each is listed with its
 * place. The button that was refused stays, so the reason is never hidden.
 */
export function GateNotice({
  refusal,
  planId,
  onLeave,
}: {
  refusal: PlanGateRefusal;
  planId: string;
  /** Closes a sheet before the checks open. */
  onLeave?: () => void;
}) {
  return (
    <View style={styles.box} testID="gate-notice" accessibilityLiveRegion="assertive">
      <Text variant="label" accessibilityRole="header">
        {PLAN_GATE_COPY.title}
      </Text>
      <Text variant="body">{PLAN_GATE_COPY.intro(refusal.version)}</Text>
      {refusal.blockers.slice(0, 5).map((b) => (
        <Text key={`${b.rule_id}:${b.element_ids.join(',')}`} variant="body">
          {b.message}
        </Text>
      ))}
      {refusal.more > 0 ? <Text variant="body">{PLAN_GATE_COPY.more(refusal.more)}</Text> : null}
      <Text variant="small" tone="secondary">
        {PLAN_GATE_COPY.scope}
      </Text>
      <Button
        label={PLAN_GATE_COPY.openChecks}
        variant="secondary"
        size="md"
        onPress={() => {
          onLeave?.();
          router.push({ pathname: '/plans/[id]', params: { id: planId, tab: 'checks' } });
        }}
        testID="gate-open-checks"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    gap: space[8],
    padding: space[16],
    borderRadius: radius.xs,
    borderWidth: size.hairline,
    borderColor: color.borderError,
    backgroundColor: color.surfaceRaised,
  },
});
