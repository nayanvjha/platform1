import { useLocalSearchParams } from 'expo-router';
import { CanvasScreen } from '@/components/canvas/CanvasScreen';
import { PushedScreen } from '@/components/PushedScreen';
import { ErrorState } from '@/components/States';
import { featureOn, useFeatures } from '@/lib/features';
import { useJourneyLink } from '@/lib/journey-links';

/** G-17: a canvas by id (from a project or a link), only while `features.canvas_phone` is on. */
export default function CanvasRoute() {
  const {
    id = '',
    name,
    assist,
    thread,
  } = useLocalSearchParams<{
    id: string;
    name?: string;
    assist?: string;
    thread?: string;
  }>();
  const features = useFeatures();
  // SMC-26: `tatva://canvases/{id}?do=plan` opens "Plan this" on the canvas.
  const link = useJourneyLink(`/canvases/${id}`, ['plan']);
  if (!featureOn(features, 'canvas_phone'))
    return (
      <PushedScreen title="Moodboard">
        <ErrorState
          title="This moodboard is not available on the phone yet"
          message="Open it on the web."
        />
      </PushedScreen>
    );
  return (
    <CanvasScreen
      id={id}
      openPlan={link.action === 'plan'}
      nameFirst={name === '1'}
      assistFirst={assist === '1'}
      thread={thread}
    />
  );
}
