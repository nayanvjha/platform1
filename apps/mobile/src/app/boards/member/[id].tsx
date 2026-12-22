import { useLocalSearchParams } from 'expo-router';
import { MemberBoardScreen } from '@/components/boards/MemberBoardScreen';

/** PT-05: a board shared with me, as a collaborator sees it (`mvx_board_collab`). */
export default function MemberBoardRoute() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  return <MemberBoardScreen boardId={id} />;
}
