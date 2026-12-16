import { useLocalSearchParams } from 'expo-router';
import { BoardDetailScreen } from '@/components/boards/BoardDetailScreen';
import { AiPictureOwner } from '@/components/boards/AiPicture';
import { BoardsPane } from '@/components/boards/BoardsPane';
import { featureOn, useFeatures } from '@/lib/features';
import { useTwoPane } from '@/lib/use-two-pane';

/** B-02 Board detail (prompt 61.2). */
export default function BoardRoute() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const beside = useTwoPane();
  const features = useFeatures();
  if (beside && featureOn(features, 'smc_phone_boards'))
    return <BoardsPane key={id} boardId={id} />;
  // T2-3b: the owner's board, so its concept pictures load.
  return (
    <AiPictureOwner>
      <BoardDetailScreen id={id} />
    </AiPictureOwner>
  );
}
