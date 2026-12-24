import { Redirect, useLocalSearchParams } from 'expo-router';
import { FeatureGate } from '@/components/NotAvailable';
import { IntentStep } from '@/components/onboarding/IntentStep';
import { useAuth } from '@/lib/auth';

/** UX-05 SCR-04 (`?mode=edit` from Account). Hidden while the switch is off. */
export default function IntentRoute() {
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const { state } = useAuth();
  // UX-05 AC-6: a link straight here never comes before consent.
  if (state.kind === 'signed_in' && state.me.consent?.required)
    return <Redirect href="/onboarding/consent" />;
  return (
    <FeatureGate ids={['mvx_onboarding_intent']}>
      <IntentStep changing={mode === 'edit'} />
    </FeatureGate>
  );
}
