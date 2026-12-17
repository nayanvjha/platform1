import { useLocalSearchParams } from 'expo-router';
import { PhonePlanEditGate } from '@/components/plan-edit/PhonePlanEditGate';
import { PlanEditScreen } from '@/components/plan-edit/PlanEditScreen';

/**
 * Design parity P4.1 (066): edit a plan on the phone (owner or editor), opened from the home
 * project hub's Rooms view. Tracker decision 3 supersedes the read-only phone viewer (D-BF-1512,
 * D-BF-1517). Checked by the founder's walks on the iPhone (TestFlight) and the low-end Android.
 */
export default function PlanEditRoute() {
  const { id = '', room } = useLocalSearchParams<{ id: string; room?: string }>();
  return (
    <PhonePlanEditGate>
      <PlanEditScreen id={id} room={room} />
    </PhonePlanEditGate>
  );
}
