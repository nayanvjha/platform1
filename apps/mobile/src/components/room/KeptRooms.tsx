import { bedroom } from '@tatva/core';
import { router } from 'expo-router';
import { View } from 'react-native';
import { ListRow } from '@/components/Display';
import { Text } from '@/components/Text';
import { bedroomApi, keepRoomsOn, roomHref } from '@/lib/bedroom';
import { useLoad } from '@/lib/design';
import { useFeatures } from '@/lib/features';
import { KEPT_ROOMS, ROOM } from './copy';

/** The bedrooms a member designed in this project. Nothing shows until there is one. */
export function KeptRooms({ projectId }: { projectId: string }) {
  return keepRoomsOn(useFeatures()) ? <Rows projectId={projectId} /> : null;
}

function Rows({ projectId }: { projectId: string }) {
  const rooms = useLoad(() => bedroomApi.list(projectId), `kept-rooms:${projectId}`);
  if (!rooms.data?.data.length) return null;
  return (
    <View testID="kept-rooms">
      <Text variant="title3" accessibilityRole="header">
        {KEPT_ROOMS.title}
      </Text>
      {rooms.data.data.map((r) => (
        <ListRow
          key={r.id}
          title={ROOM.title}
          supporting={KEPT_ROOMS.row(r.version, bedroom.money(r.total_paise))}
          onPress={() => router.push(roomHref(r.id))}
          testID={`kept-room-${r.id}`}
        />
      ))}
    </View>
  );
}
