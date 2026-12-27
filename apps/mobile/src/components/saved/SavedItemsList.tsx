import { SavedItems, type SavedItem } from '@tatva/contracts';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { boardsApi } from '@/lib/boards';
import { tileUri } from '@/lib/ideas';
import { readCache, writeCache } from '@/lib/offline-cache';
import { useReloadOnReturn } from '@/lib/reload-on-return';
import { color, radius, size, space } from '@/theme';
import { Button } from '../Button';
import { IdeaTile } from '../canvas/IdeaTile';
import { MasonryGrid, type MasonryItem } from '../canvas/MasonryGrid';
import { columnWidth, columnsFor } from '../canvas/masonry-layout';
import { useSaveToBoard, type SaveTarget } from '../canvas/SaveToBoard';
import { shortName } from '../ideas/shortName';
import { PRODUCTS_APP } from '../products/copy';
import { ProductTile } from '../products/ProductTile';
import { Banner, ErrorState, Skeleton, useOffline } from '../States';
import { STUDIO } from '../studio/copy';
import { Text } from '../Text';
import { SavedEmpty } from './SavedEmpty';
import { SAVED_ITEMS as C } from './saved-items-copy';

type Kind = 'idea' | 'product';
type Load =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; items: readonly SavedItem[]; cursor: string | null; copy: boolean };

const where = (i: SavedItem) =>
  i.board_count > 1 ? C.onBoards(i.board.name, i.board_count - 1) : C.onBoard(i.board.name);

/**
 * UX-06 FR-1: Saved's Ideas and Products. Nothing is kept here: both read what is on the member's
 * own boards, once per thing, newest save first. The bookmark on an idea opens the save sheet, so
 * it can be moved or taken off a board. What is no longer on Tatva keeps its words and opens the
 * board it is on. Offline the first page last seen is shown and says it is a saved copy.
 */
export function SavedItemsList({ kind }: { kind: Kind }) {
  const offline = useOffline();
  const { width } = useWindowDimensions();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [more, setMore] = useState<'idle' | 'loading' | 'failed'>('idle');
  const seq = useRef(0);
  const saver = useSaveToBoard('/projects?segment=boards');
  const key = `saved:${kind}`;

  const reload = useCallback(() => {
    const mine = ++seq.current;
    boardsApi.saved(kind).then(
      (page) => {
        if (mine !== seq.current) return;
        writeCache(key, page);
        setMore('idle');
        setLoad({ kind: 'ready', items: page.data, cursor: page.next_cursor, copy: false });
      },
      async () => {
        const copy = await readCache(key, SavedItems);
        if (mine !== seq.current) return;
        setMore('idle');
        setLoad((now) =>
          now.kind === 'ready'
            ? now
            : copy
              ? { kind: 'ready', items: copy.value.data, cursor: null, copy: true }
              : { kind: 'failed' },
        );
      },
    );
  }, [kind, key]);
  useEffect(() => {
    reload();
    return () => {
      seq.current += 1;
    };
  }, [reload, offline]);
  useReloadOnReturn(reload);
  // Saved somewhere else or taken off its last board from here: read the list again.
  const marks = saver.saved;
  const seen = useRef(marks);
  useEffect(() => {
    if (seen.current === marks) return;
    seen.current = marks;
    reload();
  }, [marks, reload]);

  if (load.kind === 'loading')
    return (
      <View accessibilityState={{ busy: true }} testID="saved-loading">
        <Skeleton preset="image" />
        <Skeleton lines={2} />
      </View>
    );
  if (load.kind === 'failed')
    return <ErrorState title={C.failed} message={C.failedBody} onRetry={reload} />;
  if (load.items.length === 0) return <SavedEmpty kind={kind} />;

  const { items, cursor } = load;
  const showMore = () => {
    if (!cursor) return;
    const mine = seq.current;
    setMore('loading');
    boardsApi.saved(kind, cursor).then(
      (page) => {
        if (mine !== seq.current) return;
        const known = new Set(items.map((i) => i.id));
        setLoad({
          kind: 'ready',
          items: [...items, ...page.data.filter((i) => !known.has(i.id))],
          cursor: page.next_cursor,
          copy: false,
        });
        setMore('idle');
      },
      () => mine === seq.current && setMore('failed'),
    );
  };
  const cell = columnWidth(width, columnsFor(width), false);

  return (
    <View style={styles.root} testID={`saved-${kind}`}>
      {load.copy ? <Banner tone="info" title={C.savedCopy} /> : null}
      <Text variant="caption" tone="tertiary">
        {C.count(items.length, cursor !== null)}
      </Text>
      {kind === 'idea' ? (
        <View style={styles.bleed}>
          <MasonryGrid
            items={items.map((i) => ideaItem(i, saver.open))}
            status="loaded"
            nested
            width={width}
            listLabel={C.ideasList}
          />
        </View>
      ) : (
        <View style={styles.grid} accessibilityRole="list" accessibilityLabel={C.productsList}>
          {items.map((i) => (
            <View key={i.id} style={[styles.cell, { width: cell }]}>
              {i.product ? (
                <ProductTile
                  card={i.product}
                  width={cell}
                  onPress={() => router.push(`/products/${i.product!.id}`)}
                />
              ) : (
                <GoneTile item={i} width={cell} line={PRODUCTS_APP.gone} />
              )}
              <Text variant="caption" tone="tertiary" numberOfLines={2}>
                {where(i)}
              </Text>
            </View>
          ))}
        </View>
      )}
      {more === 'failed' ? (
        <Text variant="caption" tone="secondary" accessibilityRole="alert">
          {C.failed}
        </Text>
      ) : null}
      {cursor ? (
        <Button
          label={C.more}
          variant="secondary"
          size="md"
          loading={more === 'loading'}
          loadingLabel={C.loadingMore}
          disabled={offline}
          onPress={showMore}
        />
      ) : null}
      {saver.sheet}
    </View>
  );
}

/** One saved idea or library design as the feed draws it; its words when it is no longer there. */
function ideaItem(i: SavedItem, save: (t: SaveTarget) => void): MasonryItem {
  const image = i.idea?.image ?? i.design?.image ?? null;
  const uri = i.idea?.image.url ?? (i.design ? tileUri(i.design.image) : null);
  if (!image || !uri)
    return {
      id: i.id,
      aspect: 1,
      render: ({ width }) => <GoneTile item={i} width={width} line={C.ideaGone} />,
    };
  const title = i.design?.title ?? i.snapshot.title ?? C.ideas;
  const maker = i.idea ? shortName(i.idea.professional.display_name) : i.design!.source_name;
  return {
    id: i.id,
    aspect: image.width && image.height ? image.width / image.height : 1,
    render: ({ width }) => (
      <IdeaTile
        image={{
          uri,
          width: image.width ?? 4,
          height: image.height ?? 3,
          placeholderHash: i.design?.image.placeholder_hash ?? i.snapshot.placeholder_hash,
        }}
        room={title}
        professional={maker}
        tag={i.design ? STUDIO.kind[i.design.label] : undefined}
        name={`${title}, ${maker}, ${where(i)}`}
        width={width}
        saved
        onPress={() =>
          router.push(
            i.design ? `/studio/library/${i.design.id}` : `/ideas/${i.idea!.portfolio_image_id}`,
          )
        }
        onSave={() =>
          save({
            ...(i.design
              ? { libraryDesignId: i.design.id }
              : { portfolioImageId: i.idea!.portfolio_image_id }),
            roomType: null,
            imageUrl: uri,
            title,
          })
        }
      />
    ),
  };
}

function GoneTile({ item, width, line }: { item: SavedItem; width: number; line: string }) {
  const title = item.snapshot.title ?? C.ideas;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, line, where(item)].join(', ')}
      accessibilityHint={C.openBoard(item.board.name)}
      onPress={() => router.push(`/boards/${item.board.id}`)}
      style={[styles.gone, { width, minHeight: width }]}
    >
      <Text variant="label" numberOfLines={3}>
        {title}
      </Text>
      {item.snapshot.professional_name ? (
        <Text variant="caption" tone="secondary" numberOfLines={1}>
          {item.snapshot.professional_name}
        </Text>
      ) : null}
      <Text variant="caption" tone="tertiary">
        {line}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { gap: space[16] },
  bleed: { marginHorizontal: -size.gutter },
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space[12], rowGap: space[24] },
  cell: { gap: space[4] },
  gone: {
    gap: space[4],
    padding: space[12],
    justifyContent: 'flex-end',
    borderRadius: radius.img,
    backgroundColor: color.bgSunken,
  },
});
