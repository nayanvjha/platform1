import { useLocalSearchParams } from 'expo-router';
import { CanvasListScreen } from '@/components/canvas/CanvasListScreen';

/** G-17: a home project's free canvases, opened from the project's More sheet. */
export default function CanvasesRoute() {
  const { project = '' } = useLocalSearchParams<{ project: string }>();
  return <CanvasListScreen projectId={project} />;
}
