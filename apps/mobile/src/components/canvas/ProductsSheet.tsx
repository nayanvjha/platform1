import type { MoodboardProductList } from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { groupByRoom, productRowText, productsApi } from '@/lib/canvas/moodboard-products';
import { space } from '@/theme';
import { Banner, Skeleton } from '../States';
import { Text } from '../Text';
import { CanvasSheet } from './CanvasSheet';

const WORDS = {
  title: 'What is on this moodboard',
  empty: 'No products on this moodboard yet.',
  failed: 'Products could not load. Try again.',
  offline: 'Connect to the internet to see the products.',
};

/**
 * MB-06 (`mvx_moodboard_products`): the real products on the moodboard, grouped by room, with the
 * size said in words and no price. TODO(UX-03): the shared sheet kit replaces this sheet. Asking the
 * maker and the variant picker come in a later part.
 */
export function ProductsSheet({
  visible,
  onClose,
  docId,
  offline,
}: {
  visible: boolean;
  onClose: () => void;
  docId: string;
  offline: boolean;
}) {
  const [list, setList] = useState<MoodboardProductList | 'failed' | null>(null);
  useEffect(() => {
    if (!visible || offline) return;
    let live = true;
    setList(null);
    void productsApi.list(docId).then(
      (r) => live && setList(r.data),
      () => live && setList('failed'),
    );
    return () => {
      live = false;
    };
  }, [visible, docId, offline]);
  return (
    <CanvasSheet visible={visible} onClose={onClose} title={WORDS.title}>
      <View style={styles.body} testID="canvas-products-sheet">
        {offline ? (
          <Banner tone="neutral" title={WORDS.offline} />
        ) : list === 'failed' ? (
          <Banner tone="neutral" title={WORDS.failed} />
        ) : list === null ? (
          <Skeleton preset="row" />
        ) : list.items.length === 0 ? (
          <Text variant="body" tone="secondary">
            {WORDS.empty}
          </Text>
        ) : (
          <>
            {groupByRoom(list.items).map((g) => (
              <View key={g.room} style={styles.group}>
                <Text variant="caption" tone="secondary" accessibilityRole="header">
                  {g.room} ({g.items.length})
                </Text>
                {g.items.map((p) => (
                  <Text
                    key={p.element_id}
                    variant="body"
                    accessibilityLabel={`Product ${productRowText(p)}`}
                    style={styles.row}
                  >
                    {productRowText(p)}
                  </Text>
                ))}
              </View>
            ))}
            <Text variant="caption" tone="secondary">
              {list.price_note}
            </Text>
          </>
        )}
      </View>
    </CanvasSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: space[3] },
  group: { gap: space[2] },
  row: { minHeight: 48, paddingVertical: space[2] },
});
