import { Redirect, useLocalSearchParams } from 'expo-router';
import { NewPlanScreen } from '@/components/plans/NewPlanScreen';
import { useFeatures } from '@/lib/features';
import { planOnPhoneOn } from '@/lib/plan-create';

/** "Plan a new house": `?project=` saves the plan into that home project, else into a new one. */
export default function NewPlanRoute() {
  const { project } = useLocalSearchParams<{ project?: string }>();
  const features = useFeatures();
  if (!planOnPhoneOn(features)) return <Redirect href="/plans" />;
  return <NewPlanScreen projectId={typeof project === 'string' && project ? project : null} />;
}
