import { BoardsPane } from '@/components/boards/BoardsPane';
import { BOARDS } from '@/components/boards/copy';
import { MyBoards } from '@/components/boards/MyBoards';
import { PushedScreen } from '@/components/PushedScreen';
import { featureOn, useFeatures } from '@/lib/features';
import { useTwoPane } from '@/lib/use-two-pane';

/** B-01 as a pushed screen (C-04 "Open my boards", back from B-02 deep links). */
export default function BoardsRoute() {
  const beside = useTwoPane();
  const features = useFeatures();
  if (beside && featureOn(features, 'smc_phone_boards')) return <BoardsPane />;
  return (
    <PushedScreen title={BOARDS.segBoards}>
      <MyBoards />
    </PushedScreen>
  );
}
