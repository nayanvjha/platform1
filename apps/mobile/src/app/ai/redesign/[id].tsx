import { Redirect, useLocalSearchParams } from 'expo-router';
import { designerOn } from '@/components/ai-workspace/designer-model';
import { RoomRedesign } from '@/components/ai/RoomRedesign';
import { RedesignHandOff } from '@/components/ai-workspace/WorkspaceHandOff';
import { useFeatures, useFeaturesLoaded } from '@/lib/features';

/**
 * EC-009 redesign: `new` with `?set=` starts one from a saved room; a run id opens one. ARD 04B:
 * while `ai_workspace` is on, both hand off into an AI Redesign project instead. AI-01 (FR-6): `new`
 * without a saved room opens "Redesign my room" while the guided flow is on; a run id still opens
 * that run, so old deep links keep working.
 */
export default function RoomRedesignRoute() {
  const { id, set } = useLocalSearchParams<{ id: string; set?: string }>();
  const features = useFeatures();
  const loaded = useFeaturesLoaded();
  if (!loaded) return null;
  if (id === 'new' && !set && designerOn(features)) return <Redirect href="/ai/designer" />;
  const old = id === 'new' ? <RoomRedesign setId={set} /> : <RoomRedesign runId={id} />;
  return <RedesignHandOff id={id} set={set} fallback={old} />;
}
