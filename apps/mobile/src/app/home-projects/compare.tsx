import { useLocalSearchParams } from 'expo-router';
import { CompareScreen } from '@/components/projects/ShortlistScreens';

/** HZ-08 compare: `tatva://home-projects/compare?project=<id>&ids=<a>,<b>[,<c>]`. */
export default function CompareRoute() {
  const { project = '', ids = '' } = useLocalSearchParams<{ project?: string; ids?: string }>();
  const list = ids.split(',').filter((s) => s.length > 0);
  // A new set of ids starts a fresh comparison (its own load and measured row heights).
  return <CompareScreen key={`${project}:${list.join(',')}`} projectId={project} ids={list} />;
}
