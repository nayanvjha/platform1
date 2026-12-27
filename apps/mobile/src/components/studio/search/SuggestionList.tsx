import type { StudioSuggestion } from '@tatva/contracts';
import { Pressable, StyleSheet, View } from 'react-native';
import { color, radius, size, space } from '@/theme';
import { Text } from '../../Text';
import { STUDIO } from '../copy';

export type SuggestState =
  { kind: 'idle' } | { kind: 'loading' } | { kind: 'rows'; rows: readonly StudioSuggestion[] };

/** The most suggestion rows ST-03 shows (D-TC-65, `studio.search.suggest_limit` 8, PROPOSED). */
export const SUGGEST_ROWS = 8;

/**
 * SuggestionList (ST-03, TC-4b, D-TC-65, D-TC-72): Tatva's own words that start with what is being
 * typed, at most 8 rows, each a 44 pt row with its kind on the right. A list for screen readers.
 * While the answer is on its way it shows a skeleton of three rows. Choosing a row never sends the
 * typed words anywhere; the event carries the row's position only.
 */
export function SuggestionList({
  state,
  onPick,
}: {
  state: SuggestState;
  onPick: (row: StudioSuggestion, position: number) => void;
}) {
  if (state.kind === 'idle') return null;
  if (state.kind === 'loading') return <SuggestionSkeleton />;
  const rows = state.rows.slice(0, SUGGEST_ROWS);
  if (rows.length === 0) return null;
  return (
    <View accessibilityRole="list" accessibilityLabel={STUDIO.suggestions} style={s.list}>
      {rows.map((row, i) => (
        <SuggestionRow
          key={`${row.kind}:${row.slug}`}
          label={row.label}
          kind={STUDIO.chipKind[row.kind]}
          onPress={() => onPick(row, i)}
        />
      ))}
    </View>
  );
}

/** Three quiet rows while the answer is on its way. */
export function SuggestionSkeleton() {
  return (
    <View
      accessibilityLabel={STUDIO.suggestionsLoading}
      accessibilityState={{ busy: true }}
      style={s.list}
    >
      {[0, 1, 2].map((i) => (
        <View
          key={i}
          style={s.skeleton}
          testID="suggestion-skeleton"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <View style={[s.bone, i === 2 ? s.boneShort : s.boneLong]} />
        </View>
      ))}
    </View>
  );
}

/** One suggestion: its word, and what it is unless the list's own heading already says so. */
export function SuggestionRow({
  label,
  kind,
  showKind = true,
  onPress,
}: {
  label: string;
  kind: string;
  showKind?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${kind}`}
      onPress={onPress}
      style={({ pressed }) => [s.row, pressed && s.pressed]}
    >
      <Text variant="body" style={s.label} numberOfLines={1}>
        {label}
      </Text>
      {showKind ? (
        <Text variant="caption" tone="tertiary">
          {kind}
        </Text>
      ) : null}
    </Pressable>
  );
}

const s = StyleSheet.create({
  list: { paddingHorizontal: size.gutter },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    minHeight: size.row,
    paddingVertical: space[8],
    borderBottomWidth: size.hairline,
    borderBottomColor: color.borderSubtle,
  },
  pressed: { backgroundColor: color.bgSubtle },
  label: { flex: 1 },
  skeleton: { minHeight: size.row, justifyContent: 'center' },
  bone: { height: space[12], borderRadius: radius.xs, backgroundColor: color.bgSunken },
  boneLong: { width: '70%' },
  boneShort: { width: '45%' },
});
