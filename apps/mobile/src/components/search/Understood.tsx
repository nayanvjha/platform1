import {
  SearchParseResult,
  type NotUnderstoodReason,
  type ParsedChip,
  type ScopeChip,
  type SearchParseSurface,
  type SearchScope,
} from '@tatva/contracts';
import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, ScrollView, StyleSheet, View } from 'react-native';
import { api, ApiError, NetworkError } from '@/lib/api';
import { featureOn, useFeatures } from '@/lib/features';
import { searchV2On } from '@/lib/search-scope';
import { shortDate } from '@/lib/sign-in-flow';
import { size, space } from '@/theme';
import { Button } from '../Button';
import { Skeleton } from '../States';
import { ChipRow } from '../studio/search/ChipRow';
import { Text } from '../Text';
import { UNDERSTOOD as C } from './understood-copy';

/** One sentence, what was read in it, and the filters the person has kept. */
export interface Understanding {
  text: string;
  result: SearchParseResult;
  chips: readonly ParsedChip[];
}

/**
 * SMC-10: reads a sentence into filters (`POST /search/parse`, in the body only, MVP-D-077) and
 * keeps them until the person shows the results. `on` is false while the switch is off, and the
 * screens then search at once, as before. A server that cannot read sentences means a plain word
 * search (`plain`); no connection and "too many searches" are the screen's own messages (`failed`).
 * Android back puts the filters away first, then leaves the screen.
 */
export function useUnderstanding(surface: SearchParseSurface) {
  const features = useFeatures();
  const on = featureOn(features, 'smc_nl_search');
  // PT-06: with a scope the answer also says which words a budget band came from (`scope_chips`).
  const scope: SearchScope | null = surface === 'ideas' && searchV2On(features) ? 'ideas' : null;
  const [reading, setReading] = useState(false);
  const [understanding, setUnderstanding] = useState<Understanding | null>(null);
  const turn = useRef(0);

  const clear = useCallback(() => {
    turn.current += 1;
    setReading(false);
    setUnderstanding(null);
  }, []);

  useEffect(() => {
    if (!understanding) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      clear();
      return true;
    });
    return () => sub.remove();
  }, [understanding, clear]);

  const read = (text: string, otherwise: { plain: () => void; failed: (err: unknown) => void }) => {
    const mine = ++turn.current;
    setUnderstanding(null);
    setReading(true);
    api
      .request('/search/parse', {
        method: 'POST',
        body: { q: text, surface, ...(scope ? { scope } : {}) },
        schema: SearchParseResult,
        screenId: surface === 'ideas' ? 'C-03' : 'ST-03',
      })
      .then(
        (result) => {
          if (mine !== turn.current) return;
          setReading(false);
          setUnderstanding({ text, result, chips: result.chips });
        },
        (err: unknown) => {
          if (mine !== turn.current) return;
          setReading(false);
          const limited = err instanceof ApiError && err.code === 'RATE_LIMITED';
          if (limited || err instanceof NetworkError) otherwise.failed(err);
          else otherwise.plain();
        },
      );
  };

  const remove = (chip: ParsedChip) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    setUnderstanding((u) => (u ? { ...u, chips: u.chips.filter((c) => c !== chip) } : u));
  };

  return { on, reading, understanding, read, remove, clear };
}

const LEFT_OUT: readonly (readonly [NotUnderstoodReason, string])[] = [
  ['unknown', C.unknown],
  ['amount', C.amount],
  ['not_used_here', C.notHere],
];

/** The words a budget band came from, when the server said them (PT-06 FR-7). */
export function budgetWords(chip: ParsedChip, scoped: readonly ScopeChip[] = []): string | null {
  if (chip.kind !== 'budget') return null;
  return scoped.find((c) => c.key === 'budget' && c.value === chip.slug)?.words ?? null;
}

/** The filters above the results, each removable, what was left out, and "Show results". */
export function Understood({
  understanding,
  busy,
  disabled,
  onRemove,
  onClear,
  onShow,
}: {
  /** Null while the sentence is being read. */
  understanding: Understanding | null;
  busy: boolean;
  disabled: boolean;
  onRemove: (chip: ParsedChip) => void;
  onClear: () => void;
  onShow: (from: Understanding) => void;
}) {
  if (!understanding)
    return (
      <View style={s.page} testID="understood-reading">
        <Skeleton preset="row" />
      </View>
    );
  const { chips, result } = understanding;
  return (
    <ScrollView
      contentContainerStyle={s.body}
      keyboardShouldPersistTaps="handled"
      testID="understood"
    >
      <Text variant="title3" accessibilityRole="header" style={s.inset}>
        {C.title}
      </Text>
      <ChipRow
        chips={chips}
        noteOf={(c) => {
          const said = budgetWords(c, result.scope_chips);
          if (said) return C.fromSaid(said);
          return c.source === 'tatva_ai'
            ? C.fromTatvaAi
            : c.source === 'amount_band'
              ? C.fromAmount
              : C.fromWords;
        }}
        onRemove={onRemove}
        onClearAll={onClear}
        disabled={disabled}
      />
      <View style={s.notes} accessibilityLiveRegion="polite">
        {chips.length === 0 ? (
          <Text variant="body" tone="secondary">
            {C.nothing}
          </Text>
        ) : null}
        {chips.map((c) =>
          c.basis ? (
            <Text key={c.slug} variant="small">
              {C.amountBasis(c.basis.quotation_count, shortDate(c.basis.as_of))}
            </Text>
          ) : null,
        )}
        {LEFT_OUT.map(([reason, title]) => {
          const words = result.not_understood.filter((n) => n.reason === reason);
          return words.length > 0 ? (
            <Text key={reason} variant="small">
              {`${title}: ${words.map((n) => n.text).join(', ')}`}
            </Text>
          ) : null;
        })}
        {result.reason ? (
          <Text variant="small" tone="secondary">
            {C.simple}
          </Text>
        ) : null}
      </View>
      <View style={s.inset}>
        <Button
          label={C.show}
          loading={busy}
          disabled={disabled}
          onPress={() => onShow(understanding)}
        />
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { paddingHorizontal: size.gutter, paddingTop: space[16] },
  body: { paddingTop: space[16], paddingBottom: space[24], gap: space[16] },
  inset: { paddingHorizontal: size.gutter },
  notes: { paddingHorizontal: size.gutter, gap: space[8] },
});
