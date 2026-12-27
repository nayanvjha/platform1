import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { ErrorState, Skeleton } from '@/components/States';
import { Text } from '@/components/Text';
import {
  boardHref,
  recentHits,
  useBoardsSearch,
  type FoundBoard,
  type SearchHit,
} from '@/lib/universal-search';
import { color, size, space } from '@/theme';
import { SearchResultRow } from './SearchResultRow';
import { SEARCH_SCOPE as C } from './search-scope-copy';

/** A board as a result: its name, how much of it matched, and up to three of the matches. */
function hitOf(b: FoundBoard): SearchHit {
  const more = b.total_items - b.items.length;
  return {
    id: b.board_id,
    title: b.board_name,
    meta: C.boardLine(b.total_items, b.shared),
    href: boardHref(b),
    image: null,
    ...(b.items.length > 0
      ? {
          note: [
            ...b.items.map((i) => C.match[i.matched](i.text)),
            ...(more > 0 ? [C.moreOnBoard(more)] : []),
          ].join('\n'),
        }
      : {}),
  };
}

/**
 * PT-06 FR-8, the My boards scope: every board the member may open whose items say the words, in a
 * note, a title, a section or what was liked, each opening its board. What was found stays while the
 * next answer loads, so the page does not jump at every letter.
 */
export function BoardsResults({ q }: { q: string }) {
  const found = useBoardsSearch(q, true, false);
  if (found.status === 'idle')
    return (
      <Text variant="title2" tone="secondary">
        {C.boardsPrompt}
      </Text>
    );
  if (found.status === 'failed')
    return (
      <ErrorState
        variant="region"
        title={C.failedTitle}
        message={found.problem?.kind === 'offline' ? C.failedOffline : C.failedGeneric}
        error={found.problem}
        onRetry={found.retry}
      />
    );
  const loading = found.status === 'loading';
  if (found.boards.length === 0)
    return loading ? (
      <View testID="search-loading" accessibilityLabel={C.boardsLoading}>
        <Skeleton preset="row" lines={2} />
      </View>
    ) : (
      <View style={s.group} accessibilityLiveRegion="polite" testID="search-no-matches">
        <Text variant="title2" accessibilityRole="header">
          {C.boardsNone(q.trim())}
        </Text>
        <Text variant="small" tone="tertiary">
          {C.boardsNoneHint}
        </Text>
      </View>
    );
  return (
    <View style={s.group} testID="search-boards">
      <Text variant="small" tone="secondary" accessibilityLiveRegion="polite">
        {C.boardsCount(found.boards.length)}
      </Text>
      <View style={s.rows}>
        {found.boards.map((b) => {
          const hit = hitOf(b);
          return (
            <View key={hit.id} style={s.row}>
              <SearchResultRow
                kind="collections"
                hit={hit}
                line={hit.meta}
                onPress={() => {
                  // "Recent" keeps the board, not the words it was found by.
                  const { note: _found, ...board } = hit;
                  recentHits.add({ ...board, kind: 'collections' });
                  router.push(hit.href);
                }}
                testID={`search-hit-boards-${hit.id}`}
              />
            </View>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  group: { gap: space[8] },
  rows: { borderBottomWidth: size.hairline, borderColor: color.borderSubtle },
  row: { borderTopWidth: size.hairline, borderColor: color.borderSubtle },
});
