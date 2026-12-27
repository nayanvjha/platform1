import { useLocalSearchParams } from 'expo-router';
import { FeatureGate } from '@/components/NotAvailable';
import { SettingUp } from '@/components/onboarding/SettingUp';

export default function SettingUpRoute() {
  const { from } = useLocalSearchParams<{ from?: string }>();
  return (
    <FeatureGate ids={['mvx_onboarding_intent']}>
      <SettingUp fromHome={from === 'home'} />
    </FeatureGate>
  );
}
