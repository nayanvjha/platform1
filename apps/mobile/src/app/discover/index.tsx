import { Redirect } from 'expo-router';
import { discoverHref } from '@/lib/nav-v3';

/** UX-02 FR-9: an old "/discover" link opens where professionals are found now (Community). */
export default function OldDiscoverRoute() {
  return <Redirect href={discoverHref()} />;
}
