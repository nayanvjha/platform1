import { useLocalSearchParams } from 'expo-router';
import { ReceivedDesignScreen } from '@/components/ai/ReceivedDesignScreen';

/** AI-12 FR-5: a room design sent by someone on the home project (NTF-63 opens it). */
export default function SentToMeDesignRoute() {
  const { shareId = '' } = useLocalSearchParams<{ shareId: string }>();
  return <ReceivedDesignScreen shareId={shareId} />;
}
