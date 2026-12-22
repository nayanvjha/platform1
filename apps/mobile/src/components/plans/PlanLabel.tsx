import { planLabel, type PlanDetail } from '@tatva/contracts';
import { scaleKnown } from '@tatva/design';
import { View } from 'react-native';
import { Text } from '@/components/Text';

/**
 * PS-05 (FR-8): the honest label of the plan version on screen: the level words, their one line,
 * the version and what Tatva checks do not cover. Read from the stored scene, whatever the scale
 * gate switch says.
 */
export function PlanLabel({ detail }: { detail: PlanDetail }) {
  const l = planLabel({
    planStatus: detail.status,
    scaleKnown: scaleKnown(detail.scene),
    version: detail.current_version,
  });
  return (
    <View testID="plan-label">
      <Text variant="label">{l.label}</Text>
      <Text variant="caption" tone="secondary">
        {[l.hint, l.sizes, l.version, l.notChecked].filter(Boolean).join(' ')}
      </Text>
    </View>
  );
}
