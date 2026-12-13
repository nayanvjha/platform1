import { useLocalSearchParams } from 'expo-router';
import { SiteCaptureGate } from '@/components/capture/SiteCaptureGate';
import { SiteCaptureRoomScreen } from '@/components/capture/SiteCaptureRoomScreen';

/**
 * Design parity P2.10 (screens 108 to 110): one room's photos, measurements and note. Behind
 * `plan_site_visit` (off until counsel reads the wording).
 */
export default function SiteCaptureRoomRoute() {
  const { planId = '', roomId = '' } = useLocalSearchParams<{ planId: string; roomId: string }>();
  return (
    <SiteCaptureGate>
      <SiteCaptureRoomScreen planId={planId} roomId={roomId} />
    </SiteCaptureGate>
  );
}
