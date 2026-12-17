import type { PlanScene } from '@tatva/contracts';
import {
  GENERIC_BADGE,
  GENERIC_ESTIMATE_LABEL,
  type GenericFurnitureItem,
  type PlanCommand,
  type SimpleUnits,
} from '@tatva/design';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { BottomSheet } from '@/components/Overlays';
import { SearchField } from '@/components/SearchField';
import { Text } from '@/components/Text';
import { stepText } from '@/lib/plan-edit';
import { addPieceCommand, addablePieces, newPieceId } from '@/lib/plan-furniture';
import { color, size, space } from '@/theme';
import { PLAN_EDIT } from './copy';

/**
 * Add a piece to a room, on the phone (16 Dec 2026). A new plan has no furniture, and until now the
 * phone could only replace a piece that was already there. One tap asks the plan engine for a free
 * spot (`placeFurniture`, as the web picker does) and adds the piece there as one undo step; where
 * there is no room, the engine says so under the piece. A real product is chosen with Replace.
 */
export function AddPieceSheet({
  scene,
  roomId,
  units,
  onClose,
  onAdd,
}: {
  scene: PlanScene;
  roomId: string;
  units: SimpleUnits;
  onClose: () => void;
  onAdd: (cmd: PlanCommand, id: string, label: string) => void;
}) {
  const room = scene.rooms.find((r) => r.id === roomId)!;
  const [query, setQuery] = useState('');
  const [refused, setRefused] = useState<{ key: string; why: string } | null>(null);
  const list = useMemo(() => addablePieces(room.type, query), [room.type, query]);
  const add = (item: GenericFurnitureItem) => {
    const id = newPieceId(scene);
    const res = addPieceCommand(scene, roomId, item, id);
    if (res.ok) onAdd(res.command, id, item.label);
    else setRefused({ key: item.key, why: res.message });
  };
  return (
    <BottomSheet visible onClose={onClose} title={PLAN_EDIT.addPieceTitle(room.name)}>
      <View style={styles.body} testID="add-piece-sheet">
        <SearchField
          label={PLAN_EDIT.searchLibrary}
          placeholder={PLAN_EDIT.searchPlaceholder}
          value={query}
          onChangeText={setQuery}
        />
        <Text variant="small" tone="secondary">
          {`${GENERIC_BADGE}. ${GENERIC_ESTIMATE_LABEL}.`}
        </Text>
        {list.length === 0 ? (
          <Text variant="body" tone="secondary">
            {PLAN_EDIT.noPieceFound}
          </Text>
        ) : (
          list.map((item) => {
            const line = PLAN_EDIT.pieceSize(
              stepText(item.width_mm, units),
              stepText(item.depth_mm, units),
            );
            return (
              <Pressable
                key={item.key}
                accessibilityRole="button"
                accessibilityLabel={PLAN_EDIT.addPieceA11y(item.label, line)}
                onPress={() => add(item)}
                style={({ pressed }) => [styles.option, pressed && styles.pressed]}
                testID={`add-piece-${item.key}`}
              >
                <Text variant="label">{item.label}</Text>
                <Text variant="small" tone="secondary">
                  {line}
                </Text>
                {refused?.key === item.key ? (
                  <Text variant="small" tone="danger" accessibilityLiveRegion="polite">
                    {refused.why}
                  </Text>
                ) : null}
              </Pressable>
            );
          })
        )}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  body: { gap: space[12] },
  option: {
    gap: space[4],
    minHeight: size.target,
    paddingVertical: space[12],
    borderBottomWidth: size.hairline,
    borderBottomColor: color.borderSubtle,
  },
  pressed: { backgroundColor: color.surfaceSelected },
});
