import {
  SENT_DESIGN_COPY,
  aiConceptLabelLine,
  type RedesignMessageCard as Card,
} from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/Text';
import { color, radius, size, space } from '@/theme';
import { HonestyLabel } from '../states/StateKit';

/**
 * AI-12 FR-5: a room design sent in the conversation (M-02), drawn like the shared-project card. It
 * says who it is from and that it is a Tatva AI concept, with the label every shared picture carries,
 * and opens the one version. Once the sender stops it, it says so and opens nothing.
 */
export function RedesignMessageCard({
  card,
  mine,
  counterpartFirst,
  time,
  onOpen,
}: {
  card: Card;
  mine: boolean;
  counterpartFirst: string;
  time: string;
  onOpen?: () => void;
}) {
  const from = mine
    ? SENT_DESIGN_COPY.mine(card.made_with_ai)
    : SENT_DESIGN_COPY.from(counterpartFirst, card.made_with_ai);
  const open = card.shared && onOpen ? onOpen : undefined;
  const label = card.made_with_ai && card.made_at ? aiConceptLabelLine(card.made_at) : null;
  const last = card.shared ? SENT_DESIGN_COPY.open : SENT_DESIGN_COPY.stopped;
  return (
    <Pressable
      testID="redesign-card"
      accessibilityRole={open ? 'button' : 'text'}
      accessibilityLabel={[
        from,
        card.title,
        SENT_DESIGN_COPY.version(card.version_number),
        label,
        last,
      ]
        .filter(Boolean)
        .join('. ')
        .replace(/\.\./g, '.')}
      disabled={!open}
      onPress={open}
      style={({ pressed }) => [styles.card, mine && styles.mine, pressed && styles.pressed]}
    >
      <View style={styles.type}>
        <Icon name="image" size={size.iconSm} color={color.textSecondary} />
        <Text variant="label">{from}</Text>
      </View>
      <Text variant="body">{card.title}</Text>
      <Text variant="small" tone="secondary">
        {SENT_DESIGN_COPY.version(card.version_number)}
      </Text>
      {label ? <HonestyLabel kind="ai_concept" line={label} grouped /> : null}
      <Text variant="small" style={card.shared ? styles.link : undefined}>
        {last}
      </Text>
      <Text variant="caption" tone="tertiary">
        {time}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: space[8],
    padding: space[16],
    borderRadius: radius.card,
    borderWidth: size.hairline,
    borderColor: color.borderControl,
    backgroundColor: color.surfaceRaised,
    maxWidth: 320,
    alignSelf: 'flex-start',
  },
  mine: { alignSelf: 'flex-end' },
  pressed: { backgroundColor: color.bgSunken },
  type: { flexDirection: 'row', alignItems: 'center', gap: space[4], flexShrink: 1 },
  link: { color: color.textLink },
});
