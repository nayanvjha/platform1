import { useLocalSearchParams } from 'expo-router';
import { ReceivedPlanScreen } from '@/components/messaging/ReceivedPlanScreen';

/** A home plan shared with this conversation, read by the professional (DS-061). */
export default function ReceivedPlanRoute() {
  const { planId, conversationId } = useLocalSearchParams<{
    planId: string;
    conversationId: string;
  }>();
  return <ReceivedPlanScreen planId={planId ?? ''} conversationId={conversationId ?? ''} />;
}
