import { useLocalSearchParams } from 'expo-router';
import { SiteCaptureGate } from '@/components/capture/SiteCaptureGate';
import { SiteCaptureRooms } from '@/components/capture/SiteCaptureRooms';

/**
 * Design parity P2.10 (screens 106, 107, 111): a plan's rooms with their site photos and sizes.
 * Behind `plan_site_visit` (off until counsel reads the wording). Checked by the founder's walks on
 * the iPhone (TestFlight) and the low-end Android phone only.
 */
export default function SiteCaptureRoute() {
  const { planId = '' } = useLocalSearchParams<{ planId: string }>();
  return (
    <SiteCaptureGate>
      <SiteCaptureRooms planId={planId} />
    </SiteCaptureGate>
  );
}
