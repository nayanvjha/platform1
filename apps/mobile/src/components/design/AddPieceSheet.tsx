import type { RoomType } from '@tatva/contracts';
import { DEMO_LIBRARY } from '@tatva/design';
import { ListRow } from '@/components/Display';
import { BottomSheet } from '@/components/Overlays';
import { DS } from './copy';
import { mmLabel } from './planGeometry';

type Category = (typeof DEMO_LIBRARY)[number]['category'];

const ANY_ROOM: Category[] = [
  'bed',
  'wardrobe',
  'side_table',
  'desk',
  'chair',
  'dresser',
  'bench',
  'rug',
];

/** What each room is usually furnished with, first in the list; everything else follows. */
const FIRST: Partial<Record<RoomType, Category[]>> = {
  living: ['sofa', 'coffee_table', 'tv_unit', 'side_table', 'bench', 'rug', 'chair'],
  study: ['desk', 'chair', 'rug'],
};

/** The pieces offered for a room, the ones that belong in it first (TB-7, D-TB-52: a living room
 * also offers the sofa, coffee table and TV unit). */
export function piecesFor(room: RoomType) {
  const first = FIRST[room] ?? [];
  const order = [...first, ...ANY_ROOM.filter((c) => !first.includes(c))];
  return DEMO_LIBRARY.filter((i) => order.includes(i.category)).sort(
    (a, b) => order.indexOf(a.category) - order.indexOf(b.category),
  );
}

/** "Add a piece": one tap places it in the room, where it can be dragged. */
export function AddPieceSheet({
  room,
  visible,
  onAdd,
  onClose,
}: {
  room: RoomType;
  visible: boolean;
  onAdd: (catalogId: string) => void;
  onClose: () => void;
}) {
  return (
    <BottomSheet visible={visible} title={DS.addPiece} onClose={onClose}>
      {piecesFor(room).map((i) => (
        <ListRow
          key={i.id}
          title={i.label}
          supporting={`${mmLabel(i.width_mm)} × ${mmLabel(i.depth_mm)}`}
          onPress={() => onAdd(i.id)}
          testID={`add-${i.id}`}
        />
      ))}
    </BottomSheet>
  );
}
