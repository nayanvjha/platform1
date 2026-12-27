import { Redirect, useLocalSearchParams } from 'expo-router';
import { UploadPlanScreen } from '@/components/plans/UploadPlanScreen';
import { featureOn, useFeatures } from '@/lib/features';

/**
 * PS-06 (FR-1): "Upload a plan" from the Create sheet, or from a project's plan (`?project=`), only
 * while the switch is on.
 */
export default function UploadPlanRoute() {
  const features = useFeatures();
  const { project } = useLocalSearchParams<{ project?: string }>();
  if (!featureOn(features, 'mvx_plan_upload_in_project')) return <Redirect href="/plans" />;
  return <UploadPlanScreen projectId={project} />;
}
