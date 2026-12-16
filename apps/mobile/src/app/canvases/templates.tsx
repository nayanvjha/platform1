import { useLocalSearchParams } from 'expo-router';
import { TemplatesScreen } from '@/components/canvas/TemplatesScreen';
import { NotAvailableScreen } from '@/components/NotAvailable';
import { featureOn, useFeatures } from '@/lib/features';

/** SMC-06: the template gallery, opened from a canvas. `project` is the home project it goes into. */
export default function TemplatesRoute() {
  const { project } = useLocalSearchParams<{ project?: string }>();
  const features = useFeatures();
  if (!featureOn(features, 'smc_phone_boards') || !featureOn(features, 'smc_templates'))
    return <NotAvailableScreen />;
  return <TemplatesScreen projectId={project ?? null} />;
}
