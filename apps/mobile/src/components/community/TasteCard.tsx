import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Text } from '@/components/Text';
import { tasteApi } from '@/lib/taste';
import { color, radius, space } from '@/theme';
import { TASTE } from './taste-copy';

/**
 * PT-01 FR-7: a member who skipped the step sees "Tell us your taste" in Ideas at most once a
 * week (the server decides `show_card`; showing it starts the week), dismissible for good.
 */
export function TasteCard({ show }: { show: boolean }) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    if (show) void tasteApi.mark({ card_shown: true }).catch(() => undefined);
  }, [show]);
  if (!show || hidden) return null;
  return (
    <View style={card.box} accessibilityRole="summary" testID="taste-card">
      <Text variant="label" accessibilityRole="header">
        {TASTE.cardTitle}
      </Text>
      <Text variant="small" tone="secondary">
        {TASTE.cardBody}
      </Text>
      <View style={card.actions}>
        <Button
          label={TASTE.cardAction}
          variant="secondary"
          onPress={() => {
            setHidden(true);
            router.push('/account/taste-step');
          }}
        />
        <Button label={TASTE.cardDismiss} variant="tertiary" onPress={() => setHidden(true)} />
        <Button
          label={TASTE.cardNever}
          variant="tertiary"
          onPress={() => {
            setHidden(true);
            void tasteApi.mark({ dismiss_card: true }).catch(() => undefined);
          }}
        />
      </View>
    </View>
  );
}

const card = StyleSheet.create({
  box: {
    gap: space[8],
    marginHorizontal: space[16],
    padding: space[16],
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: color.borderSubtle,
    backgroundColor: color.surfaceCard,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
});
