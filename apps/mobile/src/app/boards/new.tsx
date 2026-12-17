import { useLocalSearchParams } from 'expo-router';
import { BoardEditor } from '@/components/boards/BoardEditor';

/** B-03 create (prompt 61.3). `project`: the home project the new board is made from and joins. */
export default function NewBoardRoute() {
  const { project } = useLocalSearchParams<{ project?: string }>();
  return <BoardEditor projectId={typeof project === 'string' && project ? project : undefined} />;
}
