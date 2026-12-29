import { VISUAL_SEARCH_COPY } from '@tatva/contracts';
import { router } from 'expo-router';
import { IconButton } from '@/components/IconButton';
import { useVisualSearchAvailable } from '@/lib/visual-search';

/** The camera beside the search box (PT-07). Drawn only while the switch is on. */
export function FindLookEntry({ disabled }: { disabled: boolean }) {
  if (!useVisualSearchAvailable()) return null;
  return (
    <IconButton
      icon="camera"
      label={VISUAL_SEARCH_COPY.title}
      disabled={disabled}
      onPress={() => router.push('/find-look')}
    />
  );
}
