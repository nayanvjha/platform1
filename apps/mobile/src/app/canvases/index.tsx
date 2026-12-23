import { useLocalSearchParams } from 'expo-router';
import { CanvasListScreen } from '@/components/canvas/CanvasListScreen';
import { MoodboardListScreen } from '@/components/moodboards/MoodboardListScreen';
import { featureOn, useFeatures } from '@/lib/features';

/**
 * G-17: a home project's free canvases, opened from the project's More sheet. MB-01 FR-2: with one
 * Moodboard entry on, the same address opens the one Moodboards list on "This project".
 */
export default function CanvasesRoute() {
  const { project = '' } = useLocalSearchParams<{ project: string }>();
  const features = useFeatures();
  return featureOn(features, 'mvx_moodboard_entry') && featureOn(features, 'canvas_phone') ? (
    <MoodboardListScreen projectId={project || null} filter={project ? 'project' : 'all'} />
  ) : (
    <CanvasListScreen projectId={project} />
  );
}
