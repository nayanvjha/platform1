import {
  CATALOGUE_COLOUR_LABEL,
  CATALOGUE_MATERIAL_LABEL,
  CATALOGUE_ROOM_SHORTCUTS,
  SIZE_LABELS,
  type CatalogueItemPage,
  type CatalogueVariant,
} from '@tatva/contracts';
import { scene } from '@tatva/core';
import { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { productsApi, variantSizeText } from '@/lib/products';
import { color, radius, size, space } from '@/theme';
import { Button } from '../../Button';
import { Disclosure } from '../../Display';
import { finishFor } from '../../products/AskSupplierSheet';
import { Banner, Skeleton } from '../../States';
import { Text } from '../../Text';
import { Chips } from './parts';
import { PRODUCT_WORDS as W } from './products-copy';

export interface AskFor {
  productId: string;
  supplier: string;
  question: string;
}
/** What a person chose for a product that is on the board. */
export type ProductChoice = Pick<scene.SceneElement, 'props'>['props'];

export const sizeWords = (v: Pick<CatalogueVariant, 'size_provenance'>) =>
  SIZE_LABELS[v.size_provenance];

/**
 * MB-06: one product, from the picker (`element` absent: it can be added) or from the moodboard (its
 * size, finish and room can be changed: a preview first, then one change that one Undo takes back).
 */
export function ProductDetail({
  productId,
  element,
  canEdit,
  offline,
  busy,
  onAdd,
  onApply,
  onRemove,
  onAsk,
}: {
  productId: string;
  element?: scene.SceneElement;
  canEdit: boolean;
  offline: boolean;
  busy?: boolean;
  onAdd?: () => void;
  onApply?: (props: ProductChoice) => void;
  onRemove?: () => void;
  onAsk: (ask: AskFor) => void;
}) {
  const [item, setItem] = useState<CatalogueItemPage | 'gone' | 'failed' | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let live = true;
    void productsApi.item(productId).then(
      (r) => live && setItem(r),
      (e: unknown) =>
        live && setItem(e instanceof ApiError && e.code === 'NOT_FOUND' ? 'gone' : 'failed'),
    );
    return () => {
      live = false;
    };
  }, [productId, tries]);

  const was = {
    variant: typeof element?.props.variant_id === 'string' ? element.props.variant_id : null,
    finish: typeof element?.props.finish === 'string' ? element.props.finish : null,
    room: typeof element?.props.room === 'string' ? element.props.room : null,
  };
  const [pick, setPick] = useState<Partial<typeof was>>({});
  const remove =
    element && canEdit && onRemove ? (
      <Button label={W.remove} variant="tertiary" onPress={onRemove} testID="product-remove" />
    ) : null;

  if (item === null) return <Skeleton block={space[160]} />;
  if (item === 'failed')
    return (
      <View style={styles.body}>
        <Banner tone="danger" title={W.failed} />
        <Button
          label={W.retry}
          variant="secondary"
          onPress={() => {
            setItem(null);
            setTries((n) => n + 1);
          }}
        />
        {remove}
      </View>
    );
  if (item === 'gone')
    return (
      <View style={styles.body}>
        <Text variant="title3">
          {typeof element?.props.name === 'string' ? element.props.name : W.gone}
        </Text>
        <Banner tone="neutral" title={W.gone} message={W.goneHelp} />
        {remove}
      </View>
    );

  const variant =
    item.variants.find((v) => v.id === (pick.variant ?? was.variant)) ?? item.variants[0]!;
  // A finish belongs to a size: one the new size does not have falls back to its own first.
  const wanted = pick.finish ?? was.finish;
  const finish = variant.finishes.find((f) => f.label === wanted) ?? finishFor(variant, null);
  const room = pick.room !== undefined ? pick.room : was.room;
  const changed =
    (pick.variant != null && pick.variant !== was.variant) ||
    (pick.finish != null && finish?.label !== was.finish) ||
    (pick.room !== undefined && pick.room !== was.room);
  const photo = item.gallery[0]?.image ?? item.card.cover?.image;
  const facts = [
    ...item.card.materials.map((m) => CATALOGUE_MATERIAL_LABEL[m]),
    ...item.card.colours.map((c) => CATALOGUE_COLOUR_LABEL[c]),
  ].join(', ');
  const label = sizeWords(variant);

  const apply = () => {
    const next: ProductChoice = { ...element!.props, variant_id: variant.id };
    const line = scene.sizeLine(variant);
    if (line) next.size_line = line;
    else delete next.size_line;
    if (finish) next.finish = finish.label.slice(0, 60);
    else delete next.finish;
    if (room) next.room = room;
    else delete next.room;
    onApply?.(next);
    setPick({});
  };
  const ask = () =>
    onAsk({
      productId,
      supplier: item.supplier!.name,
      question: W.question(
        item.card.name,
        element ? [variant.label, finish?.label].filter(Boolean).join(', ') : '',
      ),
    });

  return (
    <View style={styles.body} testID="product-detail">
      {photo ? (
        <Image
          source={{ uri: photo.url }}
          style={styles.photo}
          resizeMode="cover"
          accessible
          accessibilityRole="image"
          accessibilityLabel={`Photo of ${item.card.name}`}
          accessibilityIgnoresInvertColors
          fadeDuration={0}
        />
      ) : null}
      <View>
        <Text variant="title3" accessibilityRole="header">
          {item.card.name}
        </Text>
        <Text variant="body" tone="secondary">
          {item.card.brand}
        </Text>
        {facts ? (
          <Text variant="small" tone="secondary">
            {facts}
          </Text>
        ) : null}
      </View>
      {element && canEdit && item.variants.length > 1 ? (
        <>
          <Text variant="label">{W.size}</Text>
          <Chips
            label={W.size}
            items={item.variants.map((v) => [v.id, v.label])}
            value={variant.id}
            onChange={(id) => setPick((p) => ({ ...p, variant: id }))}
          />
        </>
      ) : null}
      <Text variant="body" testID="product-size">
        {variantSizeText(variant)}
      </Text>
      <View style={styles.tag} testID="size-chip">
        <Text variant="label">{label}</Text>
      </View>
      <Disclosure title={W.sizeInfo}>
        <Text variant="small" tone="secondary">
          {label === SIZE_LABELS.manufacturer_confirmed
            ? W.confirmed
            : label === SIZE_LABELS.supplier_stated
              ? W.supplierStated
              : W.sample}
        </Text>
      </Disclosure>
      {element && canEdit && variant.finishes.length > 1 ? (
        <>
          <Text variant="label">{W.finish}</Text>
          <Chips
            label={W.finish}
            items={variant.finishes.map((f) => [f.label, f.label, f.swatch_hex] as const)}
            value={finish?.label ?? null}
            onChange={(f) => setPick((p) => ({ ...p, finish: f }))}
          />
        </>
      ) : null}
      {element && canEdit ? (
        <>
          <Text variant="label">{W.roomTag}</Text>
          <Chips
            label={W.roomTag}
            items={CATALOGUE_ROOM_SHORTCUTS.map((r) => [r.label, r.label])}
            value={room}
            // The one already chosen, tapped again, takes the room off.
            onChange={(r) => setPick((p) => ({ ...p, room: r === room ? null : r }))}
          />
        </>
      ) : null}
      <Text variant="caption" tone="secondary">
        {W.price}
      </Text>
      {changed ? (
        <View style={styles.body} accessibilityLiveRegion="polite">
          <View style={styles.chosen} testID="product-preview">
            {finish ? (
              <View
                style={[styles.swatch, { backgroundColor: finish.swatch_hex }]}
                testID="product-preview-colour"
              />
            ) : null}
            <Text variant="label" style={styles.grow}>
              {[item.card.name, variant.label, finish?.label].filter(Boolean).join(', ')}
            </Text>
          </View>
          <Text variant="small">{W.preview}</Text>
          <View style={styles.row}>
            <Button size="md" fullWidth={false} label={W.apply} onPress={apply} />
            <Button
              size="md"
              fullWidth={false}
              variant="secondary"
              label={W.reset}
              onPress={() => setPick({})}
            />
          </View>
        </View>
      ) : null}
      {onAdd ? (
        <Button
          label={W.addToBoard}
          loading={busy}
          loadingLabel={W.adding}
          disabled={offline}
          reason={offline ? W.addOffline : undefined}
          onPress={onAdd}
          testID="product-add"
        />
      ) : null}
      {item.supplier?.takes_enquiries ? (
        <>
          <Button
            label={W.ask}
            variant={onAdd || changed ? 'secondary' : 'primary'}
            disabled={offline}
            reason={offline ? W.askOffline : undefined}
            onPress={ask}
            testID="product-ask"
          />
          <Text variant="caption" tone="secondary">
            {W.askNote}
          </Text>
        </>
      ) : (
        <Text variant="small" tone="secondary">
          {W.askNone}
        </Text>
      )}
      {remove}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: space[12] },
  row: { flexDirection: 'row', gap: space[12] },
  chosen: { flexDirection: 'row', alignItems: 'center', gap: space[12] },
  grow: { flex: 1 },
  swatch: {
    width: space[48],
    height: space[48],
    borderRadius: radius.img,
    borderWidth: size.hairline,
    borderColor: color.borderDefault,
  },
  photo: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: radius.img,
    backgroundColor: color.bgSubtle,
  },
  tag: {
    alignSelf: 'flex-start',
    paddingHorizontal: space[12],
    paddingVertical: space[8],
    borderRadius: radius.ctl,
    backgroundColor: color.bgSubtle,
  },
});
