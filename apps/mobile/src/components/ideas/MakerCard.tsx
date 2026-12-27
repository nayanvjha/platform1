import { verifiedLine, type PublicCheck } from '@tatva/core';
import { StyleSheet, View } from 'react-native';
import { color, size, space } from '@/theme';
import { Button } from '../Button';
import { Avatar, ListRow, SampleTag } from '../Display';
import { Text } from '../Text';
import { DETAIL } from './detail-copy';
import { IDEAS } from './copy';

/**
 * The C-02 maker card (tatva-canvas `makerCard()`): Avatar 56, the name in serif title 2, "{business},
 * {trade}", the verified line as a dense list row that opens H-33, and View profile. The business
 * name and the checks come from the public profile; until it arrives the line reads "Verified by
 * Tatva" (the idea read itself said the maker is verified now) and does not open anything. Once
 * the profile answers "not found" (verification lapsed, MVP-T2-4) the line is gone.
 */
export function MakerCard({
  name,
  business,
  trade,
  sample,
  checks,
  verifiedAt,
  verified,
  facts = [],
  onFacts,
  onProfile,
}: {
  name: string;
  business: string | null;
  trade: string;
  sample: boolean;
  /** From the profile, null while it loads or when it could not load. */
  checks: readonly PublicCheck[] | null;
  verifiedAt: string | null;
  /**
   * Verified now (MVP-T2-4, MVP-D-132): the idea's `professional.verified` from a fresh read, and
   * the profile has not since answered "not found". False hides the verified line and the word.
   */
  verified: boolean;
  /** PT-03 FR-4: areas, rating with its count (or "New on Tatva") and reply time, as known. */
  facts?: readonly string[];
  onFacts?: () => void;
  onProfile: () => void;
}) {
  const line = (checks && verifiedLine(checks, verifiedAt)) ?? DETAIL.verified;
  return (
    <View style={styles.card} testID="idea-maker">
      <View
        style={styles.who}
        accessible
        accessibilityLabel={DETAIL.makerLabel(name, business, trade, verified, facts)}
      >
        <Avatar name={name} size="lg" />
        <View style={styles.texts}>
          <Text variant="title2" numberOfLines={2}>
            {name}
          </Text>
          <Text variant="small" tone="secondary">
            {DETAIL.makerLine(business, trade)}
          </Text>
          {facts.length > 0 ? (
            <Text variant="small" tone="secondary" testID="idea-maker-facts">
              {facts.join(' · ')}
            </Text>
          ) : null}
        </View>
      </View>
      {sample ? <SampleTag /> : null}
      {verified ? (
        <View style={styles.verified}>
          <ListRow
            icon="verified"
            title={line}
            dense
            onPress={onFacts}
            accessibilityLabel={onFacts ? DETAIL.verifiedLabel : line}
          />
        </View>
      ) : null}
      <View style={styles.link}>
        <Button
          label={IDEAS.viewProfile}
          variant="tertiary"
          size="sm"
          fullWidth={false}
          onPress={onProfile}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // On the page ground between two hairlines, as Account's groups are; no box.
  card: {
    gap: space[12],
    paddingVertical: space[16],
    borderTopWidth: size.hairline,
    borderBottomWidth: size.hairline,
    borderColor: color.borderSubtle,
  },
  who: { flexDirection: 'row', alignItems: 'center', gap: space[12] },
  texts: { flex: 1, minWidth: 0, gap: space[4] },
  // The row's icon box and the button's padding hang out, so both start on the page's left edge.
  verified: { marginLeft: -space[8] },
  link: { alignItems: 'flex-start', marginLeft: -size.button.sm.padX },
});
