import { router } from 'expo-router';
import { TasteStep } from '@/components/community/TasteStep';
import { FeatureGate } from '@/components/NotAvailable';

/** UX-05 FR-3: PT-01's taste step on one page (its own Skip and Back). */
export default function OnboardingInterestsRoute() {
  return (
    <FeatureGate ids={['mvx_onboarding_intent']}>
      <FeatureGate ids={['mvx_taste_onboarding']}>
        <TasteStep
          mode="onboarding"
          onDone={() => router.replace('/onboarding/homeowner/setting-up')}
        />
      </FeatureGate>
    </FeatureGate>
  );
}
