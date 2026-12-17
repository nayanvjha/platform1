import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { ListRow } from '@/components/Display';
import { Text } from '@/components/Text';
import { useWaitingProposals, whenText, type WaitingProposal } from '@/lib/part-proposals';
import { space } from '@/theme';
import { PART_PROPOSAL as T } from './copy';

export const proposalHref = (p: Pick<WaitingProposal, 'plan_id' | 'proposal_id'>) =>
  `/ai/proposal/${p.plan_id}/${p.proposal_id}` as const;

/**
 * AHS-P08.4: "Waiting for you", the first group on the Tatva AI home. One row per Tatva AI change
 * to a piece that the person has not yet accepted or turned down, newest first; the words are the
 * server's code-written summary, never a model's. Nothing is drawn while the Tatva AI part
 * switches are off, while it loads, or when nothing waits (an empty heading would only be noise).
 * Offline it shows the last list saved on this phone and says so.
 */
export function WaitingForYou() {
  const state = useWaitingProposals();
  if (state.kind !== 'ready' || state.items.length === 0) return null;
  return (
    <View style={styles.wrap} testID="waiting-for-you">
      <Text variant="eyebrow" tone="tertiary" accessibilityRole="header">
        {T.waiting}
      </Text>
      {state.savedAt ? (
        <Text variant="caption" tone="secondary" testID="waiting-saved">
          {T.savedOnPhone(whenText(state.savedAt))}
        </Text>
      ) : null}
      {state.items.map((p) => (
        <ListRow
          key={p.proposal_id}
          title={T.waitingLine(p.summary)}
          supporting={T.waitingFor(p.plan_title)}
          icon="ai"
          accessibilityLabel={T.waitingA11y(p.summary, p.plan_title)}
          onPress={() => router.push(proposalHref(p))}
          testID={`waiting-${p.proposal_id}`}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({ wrap: { gap: space[4] } });
