import { useLocalSearchParams } from 'expo-router';
import { PlanReviewScreen } from '@/components/plan-review/PlanReviewScreen';

/** Design parity P2.18 (076, 077): review the plan's current version, with pin comments. */
export default function PlanReviewRoute() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  return <PlanReviewScreen id={id} />;
}
