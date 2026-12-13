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
  const full = picks.length >= COMPARE_MAX;
  const ready = picks.length >= 2;

  // Whatever product is open, two or more picks can always be compared from here.
  const line = ready
    ? COMPARE.and(picks.map((p) => p.name))
    : here
      ? COMPARE.added
      : picks.length
        ? COMPARE.inCompare(picks.length)
        : COMPARE.addHelp;

  return (
    <View style={styles.bar} testID="compare-control">
      <Text variant="small" tone={ready ? 'primary' : 'secondary'} numberOfLines={2}>
        {line}
      </Text>
      <View style={styles.buttons}>
        {here ? (
          <Button
            label={COMPARE.takeOut}
            variant="tertiary"
            size="md"
            fullWidth={false}
            onPress={() => compareStore.remove(id)}
            testID="product-compare-remove"
          />
        ) : (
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
        )}
        {ready ? (
          <Button
            label={COMPARE.compareNow}
            variant="secondary"
            size="md"
            fullWidth={false}
            onPress={() => router.push(comparePath(picks.map((p) => p.id)))}
            testID="product-compare-now"
          />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { gap: space[8] },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: space[12] },
});
