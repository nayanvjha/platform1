import { useLocalSearchParams } from 'expo-router';
import { BoardQuotesScreen } from '@/components/boards/BoardQuotesScreen';
import { FeatureGate } from '@/components/NotAvailable';

/**
 * SMC-26: `tatva://boards/{id}/quotes`, a question to each supplier of the board's products. One
 * gate inside the other, because a gate opens when any of its ids is on and both are needed here.
 */
export default function BoardQuotesRoute() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  return (
    <FeatureGate ids={['smc_journey']}>
      <FeatureGate ids={['catalogue']}>
        <BoardQuotesScreen boardId={id} />
      </FeatureGate>
    </FeatureGate>
  );
}
