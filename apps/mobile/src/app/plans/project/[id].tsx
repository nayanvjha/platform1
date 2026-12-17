import { useLocalSearchParams } from 'expo-router';
import { HomeProjectScreen } from '@/components/plans/HomeProjectScreen';

/**
 * EC-J-06 on the phone: a home project's overview (people, checklist, rooms, approvals, jobs and the
 * Project Brain; EC-018, EC-019, P0.3). With the project spine on, its "Files" mode opens HP-02.
 * 006: the mode bar on a plan comes back here with `mode` (and `at`, so the same mode works twice).
 */
export default function HomeProjectRoute() {
  const {
    id = '',
    name,
    mode,
    at,
  } = useLocalSearchParams<{ id: string; name?: string; mode?: string; at?: string }>();
  // Keyed: back from a plan of another project shows that project, with nothing of this one kept.
  return <HomeProjectScreen key={id} id={id} name={name} open={{ mode, at }} />;
}
