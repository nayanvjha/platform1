import { Redirect, useLocalSearchParams } from 'expo-router';
import { designerOn } from '@/components/ai-workspace/designer-model';
import { RoomPhoto } from '@/components/ai/RoomPhoto';
import { useFeatures, useFeaturesLoaded } from '@/lib/features';

/**
 * AI-02 Room photo (TB2.4; prompt 66.2). AI-01 (FR-6): while the guided room designer is on, the
 * redesign door (`intent=redesign`) opens "Redesign my room" instead; the plain door still leads to
 * the room reading and the brief.
 */
export default function RoomPhotoRoute() {
  const { intent } = useLocalSearchParams<{ intent?: string }>();
  const features = useFeatures();
  const loaded = useFeaturesLoaded();
  if (!loaded) return null;
  if (intent === 'redesign' && designerOn(features)) return <Redirect href="/ai/designer" />;
  return <RoomPhoto intent={intent === 'redesign' ? 'redesign' : undefined} />;
}
