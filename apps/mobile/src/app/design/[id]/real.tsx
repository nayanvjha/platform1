import { useLocalSearchParams } from 'expo-router';
import { RoomRealScreen } from '@/components/design/RoomRealScreen';
import { FeatureGate } from '@/components/NotAvailable';

/** DS-07 "Visualise in Real Life": the room in 3D and as Tatva AI visual ideas. */
export default function RoomRealRoute() {
  const { id, go, tab } = useLocalSearchParams<{ id: string; go?: string; tab?: string }>();
  return (
    <FeatureGate ids={['room_visualise']}>
      <RoomRealScreen
        key={String(id)}
        id={String(id)}
        startNow={go === '1'}
        openOn={tab === '3d' ? 'room' : null}
      />
    </FeatureGate>
  );
}
