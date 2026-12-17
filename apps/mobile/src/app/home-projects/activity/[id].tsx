import { Redirect, useLocalSearchParams } from 'expo-router';
import { HomeActivityScreen } from '@/components/projects/HomeActivityScreen';
import { usePlanViewerEnabled } from '@/lib/plans';

/** 026: what happened on a home project, opened by "See all" on its overview. */
export default function HomeProjectActivityRoute() {
  const { id = '', name } = useLocalSearchParams<{ id: string; name?: string }>();
  if (!usePlanViewerEnabled() || !id) return <Redirect href="/" />;
  return <HomeActivityScreen id={id} name={name} />;
}
