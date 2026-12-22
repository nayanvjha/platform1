import { router } from 'expo-router';
import { ListRow } from '@/components/Display';
import { useFeatures } from '@/lib/features';
import { useLocale } from '@/lib/i18n';
import { onboardingOn } from '@/lib/onboarding-intent';
import { INTENT_COPY } from '../onboarding-intent-copy';

/** UX-05 FR-8: Account's one row. Homeowners only, and nothing while the switch is off. */
export function OnboardingGoalsRow({ role }: { role: 'homeowner' | 'professional' | null }) {
  const on = onboardingOn(useFeatures());
  useLocale();
  if (!on || role !== 'homeowner') return null;
  return (
    <ListRow
      title={INTENT_COPY.accountRow}
      onPress={() => router.push('/onboarding/homeowner/intent?mode=edit')}
    />
  );
}
