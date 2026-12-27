import { useLocalSearchParams } from 'expo-router';
import { FeatureGate } from '@/components/NotAvailable';
import { RoomScreen } from '@/components/room/RoomScreen';

/** A bedroom; `?id=` opens one kept in the member's projects. */
export default function RoomRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  return (
    <FeatureGate ids={['lab_room_page']}>
      <RoomScreen id={typeof id === 'string' && id ? id : undefined} />
    </FeatureGate>
  );
}
