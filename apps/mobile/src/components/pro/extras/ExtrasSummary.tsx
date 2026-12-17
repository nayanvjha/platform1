import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { View } from 'react-native';
import { ExtrasFacts, LogoMark } from '@/components/discovery/ProfessionalExtras';
import { Bone, Bones, DashedBox, LinkAction } from '@/components/pro/parts';
import { Stack } from '@/components/Layout';
import { Text } from '@/components/Text';
import { size, space } from '@/theme';
import { EXTRAS } from './copy';
import { useExtras } from './useExtras';

/** P-07: the logo, qualifications and prices as a homeowner reads them, or the way to add them. */
export function ExtrasSummary({
  first,
  editOff,
  onAdd,
}: {
  first: string;
  editOff: boolean;
  onAdd: () => void;
}) {
  const { extras, failed, refresh, reload } = useExtras();
  // Back from the extras screen: read again.
  useFocusEffect(useCallback(() => refresh(), [refresh]));
  if (!extras)
    return failed ? (
      <View>
        <Text variant="small" tone="secondary">
          {`${EXTRAS.loadFailed}.`}
        </Text>
        <LinkAction
          label="Try again"
          accessibilityLabel="Try again, logo, qualifications and prices"
          disabled={editOff}
          onPress={reload}
        />
      </View>
    ) : (
      <Bones label="Loading your logo, qualifications and prices">
        <Bone width={size.avatar.lg} height={size.avatar.lg} />
        <Bone width="60%" height={space[16]} />
      </Bones>
    );
  if (!extras.logo && !extras.qualifications.length && !extras.rates.length)
    return (
      <DashedBox>
        <LinkAction label={EXTRAS.empty} disabled={editOff} onPress={onAdd} />
      </DashedBox>
    );
  return (
    <Stack gap={16}>
      {extras.logo?.url ? (
        <LogoMark uri={extras.logo.url} alt="Your logo" side={size.avatar.lg} />
      ) : null}
      <ExtrasFacts first={first} qualifications={extras.qualifications} rates={extras.rates} />
    </Stack>
  );
}
