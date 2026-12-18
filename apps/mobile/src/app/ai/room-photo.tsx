import { Redirect, useLocalSearchParams } from 'expo-router';
import { designerOn } from '@/components/ai-workspace/designer-model';
import { RoomPhoto } from '@/components/ai/RoomPhoto';
import { useFeatures, useFeaturesLoaded } from '@/lib/features';

/**
 * AI-02 Room photo (TB2.4; prompt 66.2). AI-01 (FR-6): while the guided room designer is on, this
 * old door opens "Redesign my room" instead.
 */
export default function RoomPhotoRoute() {
  const { intent } = useLocalSearchParams<{ intent?: string }>();
  const features = useFeatures();
  const loaded = useFeaturesLoaded();
  if (!loaded) return null;
  if (designerOn(features)) return <Redirect href="/ai/designer" />;
  return <RoomPhoto intent={intent === 'redesign' ? 'redesign' : undefined} />;
}
