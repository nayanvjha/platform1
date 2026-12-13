import { useLocalSearchParams } from 'expo-router';
import { DrawingsScreen } from '@/components/plan-edit/DrawingsScreen';

/** Design parity P4.1 (067): a plan's issued drawing sets (Scenario 2 W1.09), read only. */
export default function PlanDrawingsRoute() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  return <DrawingsScreen planId={id} />;
}
