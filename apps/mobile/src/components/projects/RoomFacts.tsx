import type { PlanDetail } from '@tatva/contracts';
import { View } from 'react-native';
import type { RoomRow } from '@/lib/plan-view-model';
import { ListRow } from '../Display';
import { RoomEstimate } from '../plans/PlanEstimate';
import { ROOMS } from './rooms-copy';

/** 008 to 010: one room's size facts and the lines the estimate counted for it. */
export function RoomFacts({ plan, room }: { plan: PlanDetail; room: RoomRow }) {
  return (
    <>
      <View>
        <ListRow dense title={ROOMS.size} value={room.size ?? ROOMS.sizeUnknown} />
        {room.area ? <ListRow dense title={ROOMS.area} value={room.area} /> : null}
        {room.provenance ? <ListRow dense title={ROOMS.sizeFrom} value={room.provenance} /> : null}
      </View>
      <RoomEstimate
        plan={plan.scene}
        roomId={room.id}
        title={ROOMS.items(room.name)}
        empty={ROOMS.itemsNone}
        unmeasured={ROOMS.unmeasured}
      />
    </>
  );
}
