import { Redirect } from 'expo-router';
import { FindLookScreen } from '@/components/visual-search/FindLookScreen';
import { featureOn, useFeatures, useFeaturesLoaded } from '@/lib/features';

/** PT-07 "Find this look" (SCR-13). Gone while the switch is off; the server holds FR-9 itself. */
export default function FindLookRoute() {
  const on = featureOn(useFeatures(), 'mvx_visual_search');
  if (!useFeaturesLoaded()) return null;
  return on ? <FindLookScreen /> : <Redirect href="/search" />;
}
