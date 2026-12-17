import type { PlanCardPayload } from '@tatva/contracts';
import { Pressable, StyleSheet, View } from 'react-native';
import { Icon } from '@tatva/icons/native';
import { Text } from '@/components/Text';
import { color, radius, size, space } from '@/theme';
import { BUBBLE } from './copy';

/**
 * 079 V5: a plan sent into the conversation, drawn as a card in the thread. A plan tile sits at the
 * left, the title names the plan and the version that was sent, and a link-style "Open" opens that
 * version. The card is a snapshot: the version shown is the one that was sent, never the newest, so
 * both people read the same thing. When the plan has moved on, a quiet line says so; when sharing
 * has stopped the card stays but the action goes, because the recipient can no longer open it.
 */
export function PlanMessageCard({ card, onOpen }: { card: PlanCardPayload; onOpen?: () => void }) {
  const updated =
    card.shared && card.current_version !== null && card.current_version > card.version;
  return (
    <View style={styles.card} testID={`plan-card-${card.plan_id}`}>
      <View style={styles.tile}>
        <Icon name="plan-view" px={28} color={color.textSecondary} />
      </View>
      <View style={styles.body}>
        <Text variant="body">{BUBBLE.planTitle(card.title, card.version)}</Text>
        {card.shared ? null : (
          <Text variant="small" tone="secondary" testID="plan-card-stopped">
            {BUBBLE.planStopped}
          </Text>
        )}
        {updated ? (
          <Text variant="small" tone="secondary" testID="plan-card-updated">
            {BUBBLE.planUpdated}
          </Text>
        ) : null}
        {card.shared && onOpen ? (
          <Pressable
            onPress={onOpen}
            accessibilityRole="button"
            accessibilityLabel={BUBBLE.planOpenA11y(card.title, card.version)}
            testID="plan-card-open"
            hitSlop={8}
          >
            <Text variant="body" tone="link">
              {BUBBLE.planOpen}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const TILE = 64;

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    gap: space[12],
    padding: space[12],
    alignItems: 'center',
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
    borderRadius: radius.card,
    backgroundColor: color.surfaceRaised,
  },
  tile: {
    width: TILE,
    height: TILE,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
    backgroundColor: color.bgPage,
  },
  body: { flex: 1, minWidth: 0, gap: space[4] },
});
