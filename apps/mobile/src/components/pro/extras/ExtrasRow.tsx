import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { Button } from '@/components/Button';
import { ListRow } from '@/components/Display';
import { EXTRAS, extrasSummary } from './copy';
import { useExtras } from './useExtras';

/** P-12: the row that opens the logo, qualifications and prices, and says what is there now. */
export function ExtrasRow({ onChange }: { onChange: () => void }) {
  const { extras, refresh } = useExtras();
  useFocusEffect(useCallback(() => refresh(), [refresh]));
  return (
    <ListRow
      title={EXTRAS.title}
      supporting={extras ? (extrasSummary(extras) ?? 'None added yet') : undefined}
      trailing={
        <Button
          label="Change"
          variant="tertiary"
          size="sm"
          fullWidth={false}
          accessibilityHint="Change logo, qualifications and prices"
          onPress={onChange}
        />
      }
    />
  );
}
