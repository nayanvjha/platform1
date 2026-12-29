import { useLocalSearchParams } from 'expo-router';
import { AppPage } from '@/components/AppPage';
import { FeatureGate } from '@/components/NotAvailable';
import { NEXT } from '@/components/room/copy';

/** The room that was sent in this conversation. */
export default function SentRoomRoute() {
  const { id = '' } = useLocalSearchParams<{ id?: string }>();
  const at = encodeURIComponent(id);
  return (
    <FeatureGate ids={['lab_send_room']}>
      <AppPage title={NEXT.sent} page={`/messages/${at}/room`} here={`/messages/room/${at}`} />
    </FeatureGate>
  );
}
