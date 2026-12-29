import { RoomAppPage } from '@/components/AppPage';
import { FeatureGate } from '@/components/NotAvailable';
import { NEXT } from '@/components/room/copy';

/** Sending a kept bedroom to a professional. */
export default function SendRoomRoute() {
  return (
    <FeatureGate ids={['lab_send_room']}>
      <RoomAppPage title={NEXT.sendTitle} path="send" />
    </FeatureGate>
  );
}
