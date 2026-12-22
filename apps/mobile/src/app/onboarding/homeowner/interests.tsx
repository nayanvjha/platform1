import { router } from 'expo-router';
import { TasteStep } from '@/components/community/TasteStep';

/** UX-05 FR-3: PT-01's taste step, hosted as it is (its own Skip and Back). */
export default function OnboardingInterestsRoute() {
  return <TasteStep onDone={() => router.replace('/onboarding/homeowner/setting-up')} />;
}
