import { router, useLocalSearchParams } from 'expo-router';
import { FeatureGate } from '@/components/NotAvailable';
import { TasteStep } from '@/components/community/TasteStep';

/**
 * PT-01 SCR-04, the taste step: opened once after sign-in from Ideas (first run), from the Ideas
 * card, and from Your taste ("Change my picks", `?mode=edit`). Hidden while the switch is off.
 */
export default function TasteStepRoute() {
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  return (
    <FeatureGate ids={['mvx_taste_onboarding']}>
      <TasteStep
        mode={mode === 'edit' ? 'edit' : 'first-run'}
        onDone={() => (router.canGoBack() ? router.back() : router.replace('/canvas'))}
      />
    </FeatureGate>
  );
}
