import { useLocalSearchParams } from 'expo-router';
import { PlanReviewGate } from '@/components/plan-review/PlanReviewGate';
import { PlanReviewScreen } from '@/components/plan-review/PlanReviewScreen';

/** Design parity P2.18 (076, 077): review the plan's current version, with pin comments. */
export default function PlanReviewRoute() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  return (
    <PlanReviewGate>
      <PlanReviewScreen id={id} />
    </PlanReviewGate>
  );
}
