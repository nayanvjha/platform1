import { useLocalSearchParams } from 'expo-router';
import { PublishBoardScreen } from '@/components/publications/PublishBoardScreen';

/** PT-08 SCR-17: publish a board with a rights statement (switches off; legal gate CQ-05, CQ-07). */
export default function PublishBoardRoute() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  return <PublishBoardScreen id={id} />;
}
