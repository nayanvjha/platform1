/*
 * AI-03 (FR-1, FR-2): the "Looks" page opened from Ideas. The same looks as in a design, read from
 * the app itself, so it opens signed out and with no connection. "Try it on my room" starts the
 * guided flow with the look chosen; nothing is made until its last step is confirmed there.
 */

import type { StyleSlug } from '@tatva/contracts';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { Text } from '@/components/Text';
import { featureOn, useFeatures } from '@/lib/features';
import { useLooks } from '@/lib/workspace';
import { size, space } from '@/theme';
import { DESIGNER_ROUTE } from './DesignerGuest';
import { LookList, LookSheet } from './Looks';
import { LOOKS_COPY as COPY, allLooks } from './room-presets';

export const LOOKS_ROUTE = '/ai/looks';

export const looksOn = (features: ReturnType<typeof useFeatures>) =>
  featureOn(features, 'ai_workspace') && featureOn(features, 'mvx_ai_looks');

export function LooksScreen() {
  const features = useFeatures();
  const state = useLooks(true);
  const looks = useMemo(() => allLooks(state?.tested ?? []), [state?.tested]);
  const [open, setOpen] = useState<StyleSlug | null>(null);
  const look = looks.find((l) => l.slug === open) ?? null;
  const guided = featureOn(features, 'mvx_ai_designer_entry');
  return (
    <Screen title={COPY.title}>
      <View style={s.body}>
        <Text variant="body">{COPY.lede}</Text>
        <LookList looks={looks} onOpen={setOpen} />
      </View>
      <LookSheet
        look={look}
        onClose={() => setOpen(null)}
        action={
          guided && look
            ? {
                label: COPY.tryIt,
                onPress: () => {
                  setOpen(null);
                  router.push(`${DESIGNER_ROUTE}?look=${look.slug}`);
                },
              }
            : null
        }
      />
    </Screen>
  );
}

/** The way in from Ideas; draws nothing while the looks are off. */
export function LooksEntry() {
  const features = useFeatures();
  if (!looksOn(features)) return null;
  return (
    <View style={s.entry}>
      <Button
        label={COPY.title}
        variant="secondary"
        accessibilityHint={COPY.entryBody}
        testID="ideas-looks"
        onPress={() => router.push(LOOKS_ROUTE)}
      />
    </View>
  );
}

const s = StyleSheet.create({
  body: { gap: space[16] },
  entry: { paddingHorizontal: size.gutter },
});
