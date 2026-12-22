import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Text } from '@/components/Text';
import { ApiError, NetworkError } from '@/lib/api';
import { messageFor } from '@/lib/errors';
import { planRoomsApi } from '@/lib/plan-rooms';
import type { RoomRow } from '@/lib/plan-view-model';
import { color, radius, space } from '@/theme';
import { PLAN_APP } from './copy';
import { roomDesignHref } from '@/lib/project-routes';

/**
 * DS-041 items 7 and 10 (BF-151): every room in words, with its size in the person's units
 * (SD-29 A), its area, where the size came from (`06` section 6 words) and its direction. A room
 * linked to a room design (DS-037) opens it; for the owner, one that is not starts one from the
 * plan's sizes (`planId` given), and anyone else reads why there is none. Selecting a row selects the
 * room for "this room" in the sheet.
 */
export function RoomList({
  rows,
  selectedRoomId,
  onSelectRoom,
  planId,
  paused = false,
}: {
  rows: readonly RoomRow[];
  /** The plan, when this person may start room designs from it (its owner). */
  planId?: string;
  /** No connection: starting a design waits. */
  paused?: boolean;
  selectedRoomId: string | null;
  onSelectRoom: (id: string | null) => void;
}) {
  const [opening, setOpening] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ id: string; text: string } | null>(null);
  const design = async (id: string) => {
    if (!planId || opening) return;
    setFailed(null);
    setOpening(id);
    try {
      router.push(roomDesignHref(await planRoomsApi.designRoom(planId, id)));
    } catch (e) {
      // "This room cannot be opened yet: it is not closed by walls", in the engine's words.
      const why =
        e instanceof ApiError && typeof e.details.message === 'string' ? e.details.message : null;
      setFailed({
        id,
        text: why ?? (e instanceof NetworkError ? messageFor(e) : PLAN_APP.designRoomFailed),
      });
    } finally {
      setOpening(null);
    }
  };
  if (!rows.length)
    return (
      <Text variant="bodyLg" tone="secondary">
        {PLAN_APP.noRooms}
      </Text>
    );
  return (
    <View style={styles.list} accessibilityLabel={PLAN_APP.roomList} testID="room-list">
      {rows.map((r) => {
        const selected = r.id === selectedRoomId;
        return (
          <View key={r.id} style={[styles.row, selected && styles.selected]}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={r.a11y}
              onPress={() => onSelectRoom(selected ? null : r.id)}
              style={styles.press}
              testID={`room-row-${r.id}`}
            >
              <Text variant="title3">{r.name}</Text>
              <Text variant="bodyLg" tone="secondary">
                {/* A room named after its kind ("Dining") is not told twice. */}
                {[r.kind === r.name ? null : r.kind, r.size ?? PLAN_APP.roomOpen, r.area]
                  .filter(Boolean)
                  .join(', ')}
              </Text>
              <Text variant="bodyLg" tone="secondary">
                {[r.provenance, r.zone ? `In the ${r.zone}` : 'Direction not known yet']
                  .filter(Boolean)
                  .join('. ')}
              </Text>
            </Pressable>
            {r.design_project_id ? (
              <Button
                label={PLAN_APP.openRoom}
                variant="secondary"
                size="md"
                fullWidth={false}
                accessibilityLabel={`${PLAN_APP.openRoom}: ${r.name}`}
                onPress={() => router.push(roomDesignHref(r.design_project_id!))}
              />
            ) : planId ? (
              <>
                <Button
                  label={PLAN_APP.designRoom}
                  variant="secondary"
                  size="md"
                  fullWidth={false}
                  loading={opening === r.id}
                  loadingLabel={PLAN_APP.designingRoom}
                  disabled={paused || (opening !== null && opening !== r.id)}
                  accessibilityLabel={`${PLAN_APP.designRoom}: ${r.name}`}
                  onPress={() => void design(r.id)}
                  testID={`design-room-${r.id}`}
                />
                {failed?.id === r.id ? (
                  <Text variant="small" tone="danger" accessibilityLiveRegion="polite">
                    {failed.text}
                  </Text>
                ) : null}
              </>
            ) : (
              <Text variant="small" tone="tertiary">
                {PLAN_APP.notLinked}
              </Text>
            )}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: space[8] },
  row: {
    gap: space[8],
    padding: space[12],
    borderRadius: radius.tile,
    borderWidth: 1,
    borderColor: color.borderSubtle,
    backgroundColor: color.surfaceCard,
  },
  selected: { borderColor: color.actionPrimary, backgroundColor: color.surfaceSelected },
  press: { minHeight: 44, gap: space[4] },
});
