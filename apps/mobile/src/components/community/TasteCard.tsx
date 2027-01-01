import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { IconButton } from '@/components/IconButton';
import { tasteApi } from '@/lib/taste';
import { color, radius, size, space } from '@/theme';
import { TASTE } from './taste-copy';

/**
 * PT-01 FR-7: a member who skipped the step sees "Tell us your taste" in Ideas at most once a
 * week (the server decides `show_card`; showing it starts the week). One line, so the pictures stay
 * in view; the cross puts it away for good.
 */
export function TasteCard({ show }: { show: boolean }) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    if (show) void tasteApi.mark({ card_shown: true }).catch(() => undefined);
  }, [show]);
  if (!show || hidden) return null;
  return (
    <View style={card.box} testID="taste-card">
      <View style={card.words}>
        <Button
          label={TASTE.cardTitle}
          variant="tertiary"
          fullWidth={false}
          onPress={() => {
            setHidden(true);
            router.push('/account/taste-step');
          }}
        />
      </View>
      <IconButton
        icon="close"
        label={TASTE.cardNever}
        onPress={() => {
          setHidden(true);
          void tasteApi.mark({ dismiss_card: true }).catch(() => undefined);
        }}
      />
    </View>
  );
}

const card = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: space[16],
    borderRadius: radius.card,
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
    backgroundColor: color.surfaceCard,
  },
  words: { flex: 1, alignItems: 'flex-start' },
});
