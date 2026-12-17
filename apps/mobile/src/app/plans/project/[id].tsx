import { useLocalSearchParams } from 'expo-router';
import { HomeProjectScreen } from '@/components/plans/HomeProjectScreen';

/**
 * EC-J-06 on the phone: a home project's overview (people, checklist, rooms, approvals, jobs and the
 * Project Brain; EC-018, EC-019, P0.3). With the project spine on, its "Files" mode opens HP-02.
 */
export default function HomeProjectRoute() {
  const { id = '', name } = useLocalSearchParams<{ id: string; name?: string }>();
  return <HomeProjectScreen id={id} name={name} />;
}
