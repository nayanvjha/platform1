import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useFeatures } from '@/lib/features';
import { searchV2On } from '@/lib/search-scope';
import { space } from '@/theme';
import { Button } from '../Button';
import { SEARCH_SCOPE as C } from './search-scope-copy';

/** One filter that could go, and the search without it. */
export interface RelaxOption<T> {
  id: string;
  /** The filter's own word, "Pune". */
  label: string;
  search: T;
}
/** The server counts at most this many searches in one go, and the page offers this many. */
const ASKED = 6;
const OFFERED = 3;

/**
 * PT-06 FR-5: under a search that found nothing, "Remove Pune to see 24 more" for each filter whose
 * removal finds something, most first. The number is that search's own count, so it is what the next
 * page shows. Nothing is drawn while the switch is off, while counting, or when no count came.
 */
export function Relaxed<T>({
  options,
  count,
  onPick,
  disabled = false,
}: {
  options: readonly RelaxOption<T>[];
  count: (searches: readonly T[]) => Promise<readonly number[]>;
  onPick: (option: RelaxOption<T>) => void;
  disabled?: boolean;
}) {
  const on = searchV2On(useFeatures());
  const asked = options.slice(0, ASKED);
  // The searches themselves are the key: the parent builds a new list on every render.
  const key = JSON.stringify(asked.map((o) => o.search));
  const [answer, setAnswer] = useState<{ key: string; counts: readonly number[] } | null>(null);
  useEffect(() => {
    if (!on || disabled || key === '[]') return;
    let live = true;
    count(JSON.parse(key) as T[]).then(
      (counts) => live && setAnswer({ key, counts }),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [on, disabled, key, count]);

  if (!on || answer?.key !== key) return null;
  const offers = asked
    .map((option, i) => ({ option, more: answer.counts[i] ?? 0 }))
    .filter((o) => o.more > 0)
    .sort((a, b) => b.more - a.more)
    .slice(0, OFFERED);
  if (offers.length === 0) return null;
  return (
    <View style={s.group} accessibilityLabel={C.relaxGroup} testID="search-relax">
      {offers.map(({ option, more }) => (
        <Button
          key={option.id}
          label={C.relax(option.label, more)}
          variant="secondary"
          disabled={disabled}
          onPress={() => onPick(option)}
        />
      ))}
    </View>
  );
}

const s = StyleSheet.create({ group: { gap: space[8] } });
