import type { AdaptCandidateV2, DesignSceneV2 } from '@tatva/contracts';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Disclosure } from '@/components/Display';
import { Text } from '@/components/Text';
import { color, size, space } from '@/theme';
import { DS } from './copy';
import { PlanView } from './PlanView';
import { REAL } from './real-copy';

/**
 * The reasons a piece was picked. "No style known for the inspiration" and "No material known ..."
 * say only that no picture was given to compare with, so they are left out.
 */
export const reasonsOf = (signals: readonly { reason: string }[]): string =>
  signals
    .map((s) => s.reason)
    .filter((r) => !/^No (style|material) known/.test(r))
    .join('; ');

/**
 * The adapt candidates view (DS-03 "Adapt to my room"), shared with the TB-9 assistant: one card
 * per layout with its plan, the checks, "Why these pieces" and "Use this layout". The assistant
 * passes `why` for its "Why this one" line from the brief's weights.
 */
export function LayoutCandidates({
  candidates,
  lead,
  saving,
  onUse,
  why,
  onReal,
}: {
  candidates: readonly AdaptCandidateV2[];
  lead: string;
  saving: boolean;
  onUse: (scene: DesignSceneV2) => void;
  why?: (c: AdaptCandidateV2) => string | null;
  /** Opens the layout in 3D, or as a picture ("Visualise in Real Life"); left out while off. */
  onReal?: (c: AdaptCandidateV2, what: 'picture' | '3d') => void;
}) {
  return (
    <View style={styles.group} testID="candidates">
      <Text variant="caption" tone="tertiary">
        {lead}
      </Text>
      {candidates.map((c) => {
        const reason = why?.(c) ?? null;
        return (
          <View key={c.strategy} style={styles.layout} testID={`candidate-${c.strategy}`}>
            <Text variant="title2" accessibilityRole="header">
              {c.title}
            </Text>
            <Text variant="small" tone="secondary">
              {c.intent}
            </Text>
            <PlanView scene={c.scene} report={c.validation} interactive={false} maxHeight={260} />
            <Text variant="caption" tone="tertiary">
              {c.validation.errors} to fix · {c.validation.warnings} to check
              {c.unplaced.length
                ? ` · Could not fit: ${c.unplaced.join(', ').replace('_', ' ')}`
                : ''}
            </Text>
            {reason ? (
              <View style={styles.why} testID={`why-${c.strategy}`}>
                <Text variant="label">{DS.whyThisOne}</Text>
                <Text variant="caption" tone="secondary">
                  {reason}
                </Text>
              </View>
            ) : null}
            <Disclosure title={DS.whyPieces}>
              {c.picks.map((p) => (
                <Text key={p.object_id} variant="caption" tone="secondary">
                  {c.scene.objects.find((o) => o.id === p.object_id)?.label}: {reasonsOf(p.signals)}
                </Text>
              ))}
            </Disclosure>
            {onReal ? (
              <>
                <Button
                  label={REAL.visualise}
                  size="md"
                  variant="secondary"
                  onPress={() => onReal(c, 'picture')}
                  testID={`real-${c.strategy}`}
                />
                <Button
                  label={REAL.view3d}
                  size="md"
                  variant="secondary"
                  onPress={() => onReal(c, '3d')}
                  testID={`view3d-${c.strategy}`}
                />
              </>
            ) : null}
            <Button
              label={DS.useLayout}
              variant={onReal ? 'tertiary' : 'secondary'}
              size="md"
              loading={saving}
              onPress={() => onUse(c.scene)}
            />
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: space[12] },
  why: { gap: space[2] },
  layout: {
    gap: space[8],
    paddingTop: space[16],
    borderTopWidth: size.hairline,
    borderColor: color.borderSubtle,
  },
});
