import { useLocalSearchParams } from 'expo-router';
import { ReceivedDesignScreen } from '@/components/ai/ReceivedDesignScreen';

/** AI-12 FR-5: a room design sent in a conversation. `conversationId` is the thread it came in. */
export default function ConversationDesignRoute() {
  const { shareId = '', conversationId = '' } = useLocalSearchParams<{
    shareId: string;
    conversationId: string;
  }>();
  return <ReceivedDesignScreen shareId={shareId} conversationId={conversationId} />;
}
