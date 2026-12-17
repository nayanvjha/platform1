import type { BoardProductItem } from '@tatva/contracts';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { JOURNEY_PATHS } from '@/lib/journey-links';
import { COMPARE_MAX, comparePath } from '@/lib/product-compare';
import { space } from '@/theme';
import { Button } from '../Button';
import { Checkbox } from '../Choice';
import { ListRow } from '../Display';
import { BottomSheet } from '../Overlays';
import { Text } from '../Text';
import { JOURNEY_BOARD } from './journey-copy';

/** A board product that is still listed: only these can be compared or asked about. */
export type LiveProduct = { id: string; name: string };

export const liveProducts = (items: readonly BoardProductItem[]): LiveProduct[] => {
  const out = new Map<string, LiveProduct>();
  for (const i of items)
    if (i.product) out.set(i.product_id, { id: i.product_id, name: i.product.name });
  return [...out.values()];
};

/**
 * SMC-26 "Compare materials": the board's listed products on the existing compare screen. Two or
 * three open at once; with more, the member picks which, because the compare screen holds three.
 */
export function useBoardCompare(products: readonly LiveProduct[]): {
  can: boolean;
  open: () => void;
  sheet: ReactNode;
} {
  const [visible, setVisible] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const go = (ids: readonly string[]) => router.push(comparePath(ids) as never);
  const open = () => {
    if (products.length < 2) return;
    if (products.length <= COMPARE_MAX) return go(products.map((p) => p.id));
    setPicked([]);
    setVisible(true);
  };
  const full = picked.length >= COMPARE_MAX;
  return {
    can: products.length >= 2,
    open,
    sheet: (
      <BottomSheet
        visible={visible}
        onClose={() => setVisible(false)}
        title={JOURNEY_BOARD.compare}
        footer={
          <Button
            label={JOURNEY_BOARD.compareNow(picked.length)}
            disabled={picked.length < 2}
            reason={picked.length < 2 ? JOURNEY_BOARD.compareTwo : undefined}
            onPress={() => {
              setVisible(false);
              go(picked);
            }}
            testID="board-compare-go"
          />
        }
      >
        <View style={styles.body}>
          <Text variant="small" tone="secondary">
            {JOURNEY_BOARD.comparePick(COMPARE_MAX)}
          </Text>
          {products.map((p) => {
            const on = picked.includes(p.id);
            return (
              <Checkbox
                key={p.id}
                label={p.name}
                checked={on}
                disabled={!on && full}
                onChange={(next) =>
                  setPicked((l) => (next ? [...l, p.id] : l.filter((x) => x !== p.id)))
                }
              />
            );
          })}
        </View>
      </BottomSheet>
    ),
  };
}

/** The board's "Take this further" rows for its products; nothing at all without products. */
export function BoardJourneyRows({
  boardId,
  products,
  onCompare,
}: {
  boardId: string;
  products: readonly LiveProduct[];
  onCompare: () => void;
}) {
  if (products.length === 0) return null;
  return (
    <>
      {products.length >= 2 ? (
        <ListRow
          icon="view-columns"
          title={JOURNEY_BOARD.compare}
          onPress={onCompare}
          testID="board-compare"
        />
      ) : null}
      <ListRow
        icon="comment"
        title={JOURNEY_BOARD.quotes}
        onPress={() => router.push(JOURNEY_PATHS.boardQuotes(boardId) as never)}
        testID="board-quotes"
      />
    </>
  );
}

const styles = StyleSheet.create({ body: { gap: space[12] } });
