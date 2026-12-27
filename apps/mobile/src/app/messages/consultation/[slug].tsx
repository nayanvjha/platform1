import { useLocalSearchParams } from 'expo-router';
import { ConsultationScreen } from '@/components/messaging/ConsultationScreen';

/** HZ-09 SCR-55: `tatva://messages/consultation/<slug>?project=<id>&notes=<moodboard>`. Behind `mvx_consultation`. */
export default function ConsultationRoute() {
  const {
    slug = '',
    project,
    notes,
  } = useLocalSearchParams<{ slug: string; project?: string; notes?: string }>();
  return <ConsultationScreen slug={slug} projectId={project} notesFrom={notes} />;
}
