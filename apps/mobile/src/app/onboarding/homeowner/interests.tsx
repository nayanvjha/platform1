import { router, useLocalSearchParams } from 'expo-router';
import { TasteStep } from '@/components/community/TasteStep';
import { FeatureGate } from '@/components/NotAvailable';
import { useAuth } from '@/lib/auth';
import { heldAnswers } from '@/lib/onboarding-intent';

/** UX-05 FR-3: PT-01's taste step on one page (its own Skip and Back). */
export default function OnboardingInterestsRoute() {
  const { state } = useAuth();
  const { from } = useLocalSearchParams<{ from?: string }>();
  const userId = state.kind === 'signed_in' ? state.me.id : null;
  return (
    <FeatureGate ids={['mvx_onboarding_intent']}>
      <FeatureGate ids={['mvx_taste_onboarding']}>
        <TasteStep
          mode="onboarding"
          answers={() => (userId ? heldAnswers(userId) : Promise.resolve(null))}
          onDone={() =>
            router.replace(
              from === 'home'
                ? '/onboarding/homeowner/setting-up?from=home'
                : '/onboarding/homeowner/setting-up',
            )
          }
        />
      </FeatureGate>
    </FeatureGate>
  );
}
