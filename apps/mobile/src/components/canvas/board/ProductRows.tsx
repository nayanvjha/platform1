import type { MoodboardProductList } from '@tatva/contracts';
import { StyleSheet, View } from 'react-native';
import { groupByRoom, productRowText } from '@/lib/canvas/moodboard-products';
import { space } from '@/theme';
import { Button } from '../../Button';
import { ListRow } from '../../Display';
import { Text } from '../../Text';
import { PRODUCT_WORDS as W } from './products-copy';

type Item = MoodboardProductList['items'][number];

/** "What is on this moodboard": the products by room, each with its size in words and one action. */
export function ProductRows({
  list,
  offline,
  onOpen,
  onAsk,
  asking,
}: {
  list: MoodboardProductList;
  offline: boolean;
  onOpen?: (item: Item) => void;
  onAsk?: (item: Item) => void;
  /** The row whose maker is being looked up. */
  asking?: string | null;
}) {
  return (
    <View style={styles.list} testID="moodboard-products">
      {groupByRoom(list.items).map((g) => (
        <View key={g.room}>
          <Text variant="label" accessibilityRole="header">
            {g.room} ({g.items.length})
          </Text>
          {g.items.map((p) => (
            <View key={p.element_id} style={styles.row}>
              <ListRow
                title={p.maker ? `${p.name} by ${p.maker}` : p.name}
                supporting={productRowText({ ...p, maker: null, name: '' })}
                accessibilityLabel={`Product ${productRowText(p)}`}
                onPress={onOpen ? () => onOpen(p) : undefined}
                testID={`product-row-${p.element_id}`}
              />
              {onAsk && p.status === 'active' ? (
                <Button
                  size="md"
                  variant="secondary"
                  fullWidth={false}
                  label={W.ask}
                  accessibilityLabel={`${W.ask}, ${p.name}`}
                  loading={asking === p.element_id}
                  disabled={offline || !!asking}
                  onPress={() => onAsk(p)}
                />
              ) : null}
            </View>
          ))}
        </View>
      ))}
      {onAsk && offline ? (
        <Text variant="small" tone="secondary">
          {W.askOffline}
        </Text>
      ) : null}
      <Text variant="caption" tone="secondary">
        {list.price_note}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: space[16] },
  row: { gap: space[4], paddingBottom: space[8], alignItems: 'flex-start' },
});
