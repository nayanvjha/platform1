import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { COMPARE_MAX, compareStore, comparePath, useComparePicks } from '@/lib/product-compare';
import { space } from '@/theme';
import { Button } from '../Button';
import { Text } from '../Text';
import { COMPARE } from './compare-copy';

/**
 * Design parity P2.14 (screen 069's "Compare" and its tray): the product page's footer. Adds this
 * product to the phone's compare list (up to three), and once two or more are picked offers
 * "Compare now", which opens screen 070 with their ids. The list lives on this phone only
 * (`lib/product-compare.ts`); every value on the compare screen is read from the server.
 */
export function CompareControl({ id, name }: { id: string; name: string }) {
  const picks = useComparePicks();
  const here = picks.some((p) => p.id === id);

  if (!here) {
    const full = picks.length >= COMPARE_MAX;
    return (
      <View style={styles.bar} testID="compare-control">
        <Text variant="small" tone="secondary" style={styles.line}>
          {picks.length ? COMPARE.inCompare(picks.length) : COMPARE.addHelp}
        </Text>
        <Button
          label={COMPARE.add}
          icon="add"
          variant="secondary"
          size="md"
          fullWidth={false}
          disabled={full}
          reason={full ? COMPARE.full : undefined}
          onPress={() => compareStore.add({ id, name })}
          testID="product-compare"
        />
      </View>
    );
  }

  if (picks.length < 2) {
    return (
      <View style={styles.bar} testID="compare-control">
        <Text variant="small" tone="secondary" style={styles.line}>
          {COMPARE.added}
        </Text>
        <Button
          label={COMPARE.takeOut}
          variant="tertiary"
          size="md"
          fullWidth={false}
          onPress={() => compareStore.remove(id)}
          testID="product-compare-remove"
        />
      </View>
    );
  }

  return (
    <View style={styles.bar} testID="compare-control">
      <Text variant="small" style={styles.line} numberOfLines={2}>
        {COMPARE.and(picks.map((p) => p.name))}
      </Text>
      <Button
        label={COMPARE.compareNow}
        variant="secondary"
        size="md"
        fullWidth={false}
        onPress={() => router.push(comparePath(picks.map((p) => p.id)))}
        testID="product-compare-now"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: space[12] },
  line: { flex: 1 },
});
