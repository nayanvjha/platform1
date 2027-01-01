import { Redirect } from 'expo-router';
import { FindLookScreen } from '@/components/visual-search/FindLookScreen';
import { useFeaturesLoaded } from '@/lib/features';
import { useVisualSearchAccess } from '@/lib/visual-search';

/** PT-07 "Find this look" (SCR-13). Gone while the switch is off or this person may not use it (FR-9). */
export default function FindLookRoute() {
  const access = useVisualSearchAccess();
  if (!useFeaturesLoaded() || access === null) return null;
  return access ? <FindLookScreen /> : <Redirect href="/search" />;
}
