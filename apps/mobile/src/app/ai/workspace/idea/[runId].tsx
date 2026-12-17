import { useLocalSearchParams } from 'expo-router';
import { FeatureGate } from '@/components/NotAvailable';
import { IdeaRunScreen } from '@/components/ai-workspace/IdeaScreens';

/** AI3-07: the pictures of one "Start from an idea" run (the caller's own; 404 otherwise). */
export default function IdeaRunRoute() {
  const { runId, from } = useLocalSearchParams<{ runId: string; from?: string }>();
  return (
    <FeatureGate ids={['image_generate']}>
      <IdeaRunScreen runId={runId ?? ''} fromPlan={from === 'plan'} />
    </FeatureGate>
  );
}
