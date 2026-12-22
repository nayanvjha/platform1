import { FeatureGate } from '@/components/NotAvailable';
import { YourTasteScreen } from '@/components/community/YourTasteScreen';

/** PT-01 "Your taste" (FR-4), from Account. Hidden while `mvx_taste_onboarding` is off. */
export default function YourTasteRoute() {
  return (
    <FeatureGate ids={['mvx_taste_onboarding']}>
      <YourTasteScreen />
    </FeatureGate>
  );
}
