import { useLocalSearchParams } from 'expo-router';
import { ShortlistScreen } from '@/components/projects/ShortlistScreens';

/** HZ-08 SCR-54: `tatva://home-projects/shortlist?project=<id>`. Behind `mvx_shortlist`. */
export default function ShortlistRoute() {
  const { project = '' } = useLocalSearchParams<{ project?: string }>();
  return <ShortlistScreen projectId={project} />;
}
