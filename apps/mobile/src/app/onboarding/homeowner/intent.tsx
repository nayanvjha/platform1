import { useLocalSearchParams } from 'expo-router';
import { FeatureGate } from '@/components/NotAvailable';
import { IntentStep } from '@/components/onboarding/IntentStep';

/** UX-05 SCR-04 (`?mode=edit` from Account). Hidden while the switch is off. */
export default function IntentRoute() {
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  return (
    <FeatureGate ids={['mvx_onboarding_intent']}>
      <IntentStep changing={mode === 'edit'} />
    </FeatureGate>
  );
}
