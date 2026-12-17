import { Redirect } from 'expo-router';
import { SpineProjectsScreen } from '@/components/projects/SpineScreens';
import { useAuth } from '@/lib/auth';
import { useFeatures } from '@/lib/features';
import { navV3On } from '@/lib/nav-v3';
import { spineOn } from '@/lib/project-spine';

/** G-10 HP-01: the member's home projects (behind `features.project_spine`). */
export default function HomeProjectsRoute() {
  const features = useFeatures();
  const { state } = useAuth();
  if (!spineOn(features)) return <Redirect href="/" />;
  // SMC-16: with navigation V3 the same list is the homeowner's Projects tab.
  if (navV3On(features) && state.kind === 'signed_in' && state.me.active_role === 'homeowner')
    return <Redirect href="/projects?segment=homes" />;
  return <SpineProjectsScreen />;
}
