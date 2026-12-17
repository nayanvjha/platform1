import {
  CATALOGUE_CATEGORY_LABEL,
  CATALOGUE_COLOUR_LABEL,
  CATALOGUE_DATA_STATE_LABEL,
  CATALOGUE_MATERIAL_LABEL,
  type CatalogueItemPage,
  type CatalogueVariant,
} from '@tatva/contracts';
import { router } from 'expo-router';
import { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { formatDay } from '@/lib/dates';
import { useLoad } from '@/lib/design';
import { compareStore } from '@/lib/product-compare';
import { cityName, productsApi } from '@/lib/products';
import { color, radius, size, space } from '@/theme';
import { Button } from '../Button';
import { PushedScreen } from '../PushedScreen';
import { Banner, Skeleton, useOffline } from '../States';
import { Text } from '../Text';
import { COMPARE } from './compare-copy';
import { AVAILABILITY_APP, PRODUCTS_APP } from './copy';

/** One column: the product page, or null when the product is no longer listed (404). */
export type CompareColumn = { id: string; page: CatalogueItemPage | null };

const isGone = (e: unknown) =>
  e instanceof ApiError && (e.status === 404 || e.code === 'NOT_FOUND');

/** Each product from the product page's own route; one that has gone keeps its column. */
export function loadCompareColumns(ids: readonly string[]): Promise<CompareColumn[]> {
  return Promise.all(
    ids.map((id) =>
      productsApi.item(id).then(
        (page): CompareColumn => ({ id, page }),
        (e: unknown): CompareColumn => {
          if (isGone(e)) return { id, page: null };
          throw e;
        },
      ),
    ),
  );
}

const mm = (n: number) => n.toLocaleString('en-IN');
const uniq = (xs: string[]) => [...new Set(xs)];

/** "Queen: W 1,620 × D 2,100 × H 900 mm", one line per size the record holds. */
const sizeLine = (v: CatalogueVariant, many: boolean) =>
  COMPARE.sizeLine(many ? v.label : null, mm(v.width_mm), mm(v.depth_mm), mm(v.height_mm));

/** One line per availability row, naming the size when the product has more than one. */
const availabilityLines = (p: CatalogueItemPage) => {
  const many = p.variants.length > 1;
  const label = (vid: string) => p.variants.find((v) => v.id === vid)?.label ?? null;
  return uniq(
    p.availability.map((a) =>
      COMPARE.availabilityLine(
        AVAILABILITY_APP[a.status],
        cityName(a.city),
        many ? label(a.variant_id) : null,
        formatDay(a.as_of),
        a.source,
      ),
    ),
  );
};

type Row = { key: string; label: string; value: (p: CatalogueItemPage) => string };

/** The rows of reference 070, each read from a field the product record already has. */
function rows(): Row[] {
  return [
    {
      key: 'category',
      label: COMPARE.category,
      value: (p) => CATALOGUE_CATEGORY_LABEL[p.card.category],
    },
    {
      key: 'materials',
      label: COMPARE.materials,
      value: (p) => {
        const tags = [
          ...p.card.materials.map((m) => CATALOGUE_MATERIAL_LABEL[m]),
          ...p.card.colours.map((c) => CATALOGUE_COLOUR_LABEL[c].toLowerCase()),
        ];
        return tags.length ? tags.join(', ') : COMPARE.noMaterials;
      },
    },
    {
      key: 'sizes',
      label: COMPARE.sizes,
      value: (p) => p.variants.map((v) => sizeLine(v, p.variants.length > 1)).join('\n'),
    },
    {
      key: 'finishes',
      label: COMPARE.finishes,
      value: (p) => {
        const labels = uniq(p.variants.flatMap((v) => v.finishes.map((f) => f.label)));
        return labels.length ? labels.join(', ') : COMPARE.noFinishes;
      },
    },
    {
      key: 'availability',
      label: COMPARE.availability,
      value: (p) =>
        p.availability.length ? availabilityLines(p).join('\n') : COMPARE.noAvailability,
    },
    {
      key: 'supplier',
      label: COMPARE.supplier,
      value: (p) =>
        p.supplier
          ? `${p.supplier.name}${p.supplier.city ? `, ${cityName(p.supplier.city)}` : ''}`
          : COMPARE.noSupplier,
    },
    {
      key: 'data_state',
      label: COMPARE.dataState,
      value: (p) => CATALOGUE_DATA_STATE_LABEL[p.card.data_state],
    },
    // D-EC-0601: no price is shown on Tatva, so every column reads the same honest line.
    { key: 'price', label: COMPARE.price, value: () => PRODUCTS_APP.price },
  ];
}

const LETTERS = ['A', 'B', 'C'];

/**
 * Design parity P2.14, screen 070 "Compare products". In scope by tracker decision 4 (Hindi and
 * Compare products are now in scope), which supersedes the earlier "not in recorded MVP scope"
 * audit note. Two or three products side by side: a header cell each (letter, cover, name, brand,
 * Open, Remove), then one row per field the product record already holds, with "Different" on a
 * row whose values differ. No new product data: each column is `GET /catalogue/items/:id`
 * (EC-P-04), the product page's own route. No price (D-EC-0601), no cart (D-EC-12).
 */
export function ProductCompareScreen({ ids }: { ids: string[] }) {
  const { data, error, reload } = useLoad(
    () => loadCompareColumns(ids),
    `product-compare:${ids.join(',')}`,
  );
  const offline = useOffline();
  // Removing a column is local: the other columns are already loaded, so nothing is fetched again.
  const [shown, setShown] = useState<string[]>(ids);

  const remove = (id: string) => {
    setShown((s) => s.filter((x) => x !== id));
    compareStore.remove(id);
  };

  if (shown.length === 0) {
    return (
      <PushedScreen title={COMPARE.title}>
        <View style={styles.block}>
          <Text variant="title2">{COMPARE.empty}</Text>
          <Text variant="bodyLg" tone="secondary">
            {COMPARE.emptyBody}
          </Text>
          <Button
            label={COMPARE.browse}
            variant="secondary"
            onPress={() => router.push('/products/browse')}
          />
        </View>
      </PushedScreen>
    );
  }

  if (!data) {
    return (
      <PushedScreen title={COMPARE.title}>
        {error ? (
          <View style={styles.block}>
            <Banner tone="neutral" title={offline ? COMPARE.offline : COMPARE.failed} />
            <Button label={COMPARE.tryAgain} variant="secondary" onPress={reload} />
          </View>
        ) : (
          <View accessibilityLabel={COMPARE.loading}>
            <Skeleton preset="image" />
          </View>
        )}
      </PushedScreen>
    );
  }

  const columns = shown
    .map((id) => data.find((c) => c.id === id))
    .filter((c): c is CompareColumn => c !== undefined);
  const listed = columns.filter((c) => c.page !== null);

  return (
    <PushedScreen title={COMPARE.title}>
      <Text variant="small" tone="secondary" testID="compare-count">
        {COMPARE.count(columns.length)}
      </Text>

      <View style={styles.table}>
        <View style={styles.row}>
          {columns.map((col, i) => (
            <HeaderCell
              key={col.id}
              col={col}
              letter={LETTERS[i] ?? ''}
              first={i === 0}
              onRemove={() => remove(col.id)}
            />
          ))}
        </View>

        {listed.length > 0
          ? rows().map((row) => {
              const values = columns.map((c) => (c.page ? row.value(c.page) : ''));
              const differs =
                listed.length > 1 &&
                new Set(listed.map((c) => row.value(c.page as CatalogueItemPage))).size > 1;
              return (
                <View
                  key={row.key}
                  style={[styles.field, differs && styles.fieldDiffers]}
                  testID={`compare-row-${row.key}`}
                >
                  <View style={styles.fieldHead}>
                    <Text variant="eyebrow" tone="secondary" accessibilityRole="header">
                      {row.label}
                    </Text>
                    {differs ? (
                      <View
                        style={styles.chip}
                        accessibilityLabel={COMPARE.differentLabel}
                        testID={`compare-diff-${row.key}`}
                      >
                        <Text variant="caption" style={styles.chipText}>
                          {COMPARE.different}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <View style={styles.row}>
                    {values.map((v, i) => (
                      <View key={columns[i]!.id} style={styles.cell}>
                        <Text variant={differs ? 'label' : 'body'}>{v}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              );
            })
          : null}
      </View>

      {columns.length < 2 ? (
        <View style={styles.block}>
          <Text variant="body" tone="secondary">
            {COMPARE.oneLeft}
          </Text>
          <Button
            label={COMPARE.browse}
            variant="secondary"
            onPress={() => router.push('/products/browse')}
          />
        </View>
      ) : null}
    </PushedScreen>
  );
}

function HeaderCell({
  col,
  letter,
  first,
  onRemove,
}: {
  col: CompareColumn;
  letter: string;
  first: boolean;
  onRemove: () => void;
}) {
  const c = col.page?.card;
  const name = c?.name ?? COMPARE.gone;
  return (
    <View
      style={[styles.cell, styles.head, !first && styles.headRule]}
      testID={`compare-col-${col.id}`}
    >
      <Text variant="eyebrow" tone="secondary" accessibilityLabel={COMPARE.column(letter, name)}>
        {letter}
      </Text>
      {c ? (
        c.cover ? (
          <Image
            source={{ uri: c.cover.image.url }}
            accessibilityLabel={c.cover.image.alt || c.name}
            style={styles.cover}
            resizeMode="cover"
            fadeDuration={0}
          />
        ) : (
          <View style={[styles.cover, styles.noPhoto]}>
            <Text variant="caption" tone="tertiary">
              {COMPARE.noPhoto}
            </Text>
          </View>
        )
      ) : null}
      <Text variant="label" numberOfLines={3}>
        {name}
      </Text>
      {c ? (
        <Text variant="small" tone="secondary" numberOfLines={2}>
          {c.brand}
        </Text>
      ) : null}
      <View style={styles.headActions}>
        {c ? (
          <Button
            label={COMPARE.open}
            variant="tertiary"
            size="sm"
            fullWidth={false}
            accessibilityLabel={COMPARE.openLabel(c.name)}
            onPress={() => router.push(`/products/${c.id}`)}
            testID={`compare-open-${col.id}`}
          />
        ) : null}
        <Button
          label={COMPARE.remove}
          variant="tertiary"
          size="sm"
          fullWidth={false}
          accessibilityLabel={COMPARE.removeLabel(name)}
          onPress={onRemove}
          testID={`compare-remove-${col.id}`}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: space[8] },
  table: {
    borderTopWidth: size.hairline,
    borderColor: color.borderSubtle,
  },
  row: { flexDirection: 'row', gap: space[12] },
  cell: { flex: 1, minWidth: 0 },
  head: { gap: space[8], paddingVertical: space[12] },
  headRule: {
    borderLeftWidth: size.hairline,
    borderColor: color.borderSubtle,
    paddingLeft: space[12],
  },
  headActions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[4] },
  cover: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: radius.img,
    backgroundColor: color.bgSubtle,
  },
  noPhoto: { alignItems: 'center', justifyContent: 'center' },
  field: {
    gap: space[8],
    marginHorizontal: -space[20],
    paddingHorizontal: space[20],
    paddingVertical: space[12],
    borderTopWidth: size.hairline,
    borderColor: color.borderSubtle,
  },
  // The soft selected ground: the solid one is for a chip whose text turns ivory.
  fieldDiffers: { backgroundColor: color.surfaceSelected },
  fieldHead: { flexDirection: 'row', alignItems: 'center', gap: space[8] },
  chip: {
    borderWidth: size.hairline,
    borderColor: color.borderSelected,
    borderRadius: radius.xs,
    paddingHorizontal: space[8],
    paddingVertical: space[2],
  },
  chipText: { color: color.textLink },
});
