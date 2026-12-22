import { FeatureGate } from '@/components/NotAvailable';
import { SettingUp } from '@/components/onboarding/SettingUp';

export default function SettingUpRoute() {
  return (
    <FeatureGate ids={['mvx_onboarding_intent']}>
      <SettingUp />
    </FeatureGate>
  );
}
