import { useLocalSearchParams } from 'expo-router';
import { ConsultationScreen } from '@/components/messaging/ConsultationScreen';

/**
 * HZ-09 SCR-55: `tatva://messages/consultation/<slug>?project=<id>&concept=<version id>`. Behind
 * `mvx_consultation`.
 */
export default function ConsultationRoute() {
  const {
    slug = '',
    project,
    concept,
  } = useLocalSearchParams<{ slug: string; project?: string; concept?: string }>();
  return <ConsultationScreen slug={slug} projectId={project} conceptId={concept} />;
}
