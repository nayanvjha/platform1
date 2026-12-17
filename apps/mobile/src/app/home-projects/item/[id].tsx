import { Redirect, useLocalSearchParams } from 'expo-router';
import { ProjectItemScreen } from '@/components/projects/ProjectItemScreen';
import { useFeatures } from '@/lib/features';
import { spineOn } from '@/lib/project-spine';

/** 024: one picture saved in a home project (`project` names the project it is read through). */
export default function ProjectItemRoute() {
  const { id = '', project = '' } = useLocalSearchParams<{ id: string; project?: string }>();
  const features = useFeatures();
  if (!spineOn(features) || !project) return <Redirect href="/" />;
  return <ProjectItemScreen projectId={project} itemId={id} />;
}
