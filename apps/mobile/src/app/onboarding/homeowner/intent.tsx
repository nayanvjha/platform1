import { useLocalSearchParams } from 'expo-router';
import { IntentStep } from '@/components/onboarding/IntentStep';

/** UX-05 SCR-04 (`?mode=edit` from Account). */
export default function IntentRoute() {
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  return <IntentStep changing={mode === 'edit'} />;
}
