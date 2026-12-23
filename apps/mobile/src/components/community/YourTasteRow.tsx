import { router } from 'expo-router';
import { ValueChevron } from '@/components/AccountParts';
import { ListRow } from '@/components/Display';
import { useTaste } from '@/lib/taste';
import { TASTE } from './taste-copy';

/** Account row for PT-01 "Your taste": how many picks, or "Not set". Nothing while the switch is off. */
export function YourTasteRow() {
  const taste = useTaste(true);
  if (!taste.on) return null;
  const n = taste.view ? taste.view.taste.rooms.length + taste.view.taste.styles.length : 0;
  const caption = n > 0 ? TASTE.chosenCount(n) : TASTE.notSet;
  return (
    <ListRow
      title={TASTE.yourTaste}
      trailing={<ValueChevron value={caption} />}
      accessibilityLabel={`${TASTE.yourTaste}, ${caption}`}
      onPress={() => router.push('/account/taste')}
    />
  );
}
