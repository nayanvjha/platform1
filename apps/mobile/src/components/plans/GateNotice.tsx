import { PLAN_GATE_COPY, type PlanGateRefusal } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Text } from '@/components/Text';
import { color, radius, size, space } from '@/theme';
import { PLAN_APP } from './copy';

/**
 * PS-05 (FR-5, section 6) on the phone: "Fix these first". At most 5 blockers in the findings' own
 * words, each opening the plan with its parts marked, how many more, and the way to the Checks list
 * of the plan, where each is listed with its place. The button that was refused stays, so the reason
 * is never hidden.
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
      {refusal.blockers.slice(0, 5).map((b) => {
        const show = b.element_ids.join(',');
        const key = `${b.rule_id}:${show}`;
        // About the plan as a whole: there is no part to point at.
        if (!show)
          return (
            <Text key={key} variant="body">
              {b.message}
            </Text>
          );
        return (
          <Pressable
            key={key}
            accessibilityRole="button"
            accessibilityLabel={b.message}
            accessibilityHint={PLAN_APP.showHint}
            onPress={() => {
              onLeave?.();
              router.push({
                pathname: '/plans/[id]',
                params: { id: planId, show, rule: b.rule_id },
              });
            }}
            style={({ pressed }) => [styles.blocker, pressed && styles.pressed]}
            testID="gate-blocker"
          >
            <Text variant="body" style={styles.words}>
              {b.message}
            </Text>
            <Icon name="chevron-right" size={size.iconSm} color={color.textTertiary} />
          </Pressable>
        );
      })}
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
  blocker: {
    minHeight: space[48],
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    paddingVertical: space[8],
    borderBottomWidth: size.hairline,
    borderBottomColor: color.borderSubtle,
  },
  pressed: { backgroundColor: color.bgSubtle },
  words: { flex: 1 },
  box: {
    gap: space[8],
    padding: space[16],
    borderRadius: radius.xs,
    borderWidth: size.hairline,
    borderColor: color.borderError,
    backgroundColor: color.surfaceRaised,
  },
});
