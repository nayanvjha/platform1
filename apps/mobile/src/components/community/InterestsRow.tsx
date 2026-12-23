import { router } from 'expo-router';
import { ValueChevron } from '@/components/AccountParts';
import { ListRow } from '@/components/Display';
import { interestCount, interestCountBesideTaste, useInterests } from '@/lib/member-controls';
import { useTasteOn } from '@/lib/taste';
import { MEMBER } from './copy';

/**
 * Account row for ST-05 (TC-6a, D-TC-95): "Interests" with how many are chosen, or "Not set".
 * Nothing renders while the community is off, for a guest or for a professional.
 */
export function InterestsRow({ role }: { role: 'homeowner' | 'professional' | null }) {
  const interests = useInterests(role);
  const tasteOn = useTasteOn(true);
  if (!interests.enabled) return null;
  const count = tasteOn ? interestCountBesideTaste : interestCount;
  const n = interests.value ? count(interests.value) : 0;
  const caption = n > 0 ? `${n} chosen` : MEMBER.notSet;
  return (
    <ListRow
      title={MEMBER.interestsRow}
      trailing={<ValueChevron value={caption} />}
      accessibilityLabel={`${MEMBER.interestsRow}, ${caption}`}
      onPress={() => router.push('/account/interests')}
    />
  );
}
