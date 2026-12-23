import { Redirect, useLocalSearchParams } from 'expo-router';
import { SpineProjectScreen } from '@/components/projects/SpineScreens';
import { useFeatures } from '@/lib/features';
import { usePlanViewerEnabled } from '@/lib/plans';
import { spineOn } from '@/lib/project-spine';

/**
 * G-10 HP-02: one home project. Opening a project lands on its overview (`plans/project/[id]`: plan,
 * rooms, checklist, approvals, Project Brain); `view=files` is this page, its saved items and
 * People. Before, every link stopped here, and a project with a plan read "Nothing here yet".
 */
export default function HomeProjectSpineRoute() {
  const { id = '', view } = useLocalSearchParams<{ id: string; view?: string }>();
  const features = useFeatures();
  const hub = usePlanViewerEnabled();
  if (!spineOn(features)) return <Redirect href="/" />;
  if (hub && view !== 'files' && view !== 'people')
    return <Redirect href={{ pathname: '/plans/project/[id]', params: { id } }} />;
  return <SpineProjectScreen id={id} peopleFirst={view === 'people'} />;
}
