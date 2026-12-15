import {
  boardCheckedLine,
  boardFindingText,
  boardGroups,
  boardNotCountedLine,
  RoomType,
  type BoardCheckResult,
} from '@tatva/contracts';
import { ROOM_LABEL } from '@tatva/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { canvasDocsApi } from '@/lib/canvas/api';
import { color, space } from '@/theme';
import { Button } from '../Button';
import { FilterChip } from '../Display';
import { BottomSheet } from '../Overlays';
import { Skeleton } from '../States';
import { Text } from '../Text';
import { BOARD_CHECK } from './board-check-copy';

/**
 * SMC-09: Check this board on the phone. The findings come from code on the server; the sheet lists
 * them by kind. Tapping one closes the sheet and selects its items. Nothing on the canvas changes.
 */
export function BoardCheckSheet({
  visible,
  onClose,
  docId,
  offline,
  onSelect,
}: {
  visible: boolean;
  onClose: () => void;
  docId: string;
  offline: boolean;
  onSelect: (ids: string[]) => void;
}) {
  const [result, setResult] = useState<BoardCheckResult | null>(null);
  const [failed, setFailed] = useState(false);
  const [room, setRoom] = useState<RoomType | null>(null);
  // Only the latest check may answer: choosing a room while one runs starts another.
  const turn = useRef(0);

  const load = useCallback(
    async (chosen: RoomType | null) => {
      const mine = ++turn.current;
      try {
        const r = await canvasDocsApi.check(docId, chosen ? { room_type: chosen } : {});
        if (mine !== turn.current) return;
        setFailed(false);
        setResult(r);
      } catch {
        if (mine !== turn.current) return;
        setFailed(true);
      }
    },
    [docId],
  );
  const run = (chosen: RoomType | null) => {
    setResult(null);
    setFailed(false);
    void load(chosen);
  };
  // Each opening checks the board as it is now, for the room chosen last.
  const roomRef = useRef(room);
  useEffect(() => {
    roomRef.current = room;
  }, [room]);
  useEffect(() => {
    if (visible && !offline) void load(roomRef.current);
    return () => {
      turn.current += 1;
    };
  }, [visible, offline, load]);

  const groups = result ? boardGroups(result.findings) : [];
  const chosen = room ?? result?.room_type ?? null;
  const notCounted = result?.checked.includes('essentials')
    ? boardNotCountedLine(result.not_counted)
    : null;

  return (
    <BottomSheet visible={visible} onClose={onClose} title={BOARD_CHECK.title} tabletPanel>
      <ScrollView>
        <Text variant="caption" tone="secondary">
          {BOARD_CHECK.intro}
        </Text>
        {offline ? (
          <Text style={styles.block}>{BOARD_CHECK.offline}</Text>
        ) : (
          <>
            <Text variant="caption" tone="secondary" style={styles.block}>
              {chosen ? BOARD_CHECK.room : BOARD_CHECK.chooseRoom}
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.rooms}
            >
              {RoomType.options.map((r) => (
                <FilterChip
                  key={r}
                  label={ROOM_LABEL[r]}
                  selected={chosen === r}
                  onPress={() => {
                    setRoom(r);
                    run(r);
                  }}
                />
              ))}
            </ScrollView>
            {failed ? (
              <View style={styles.block} accessibilityLiveRegion="polite">
                <Text>{BOARD_CHECK.failed}</Text>
                <Button
                  size="sm"
                  variant="secondary"
                  fullWidth={false}
                  label={BOARD_CHECK.retry}
                  onPress={() => run(room)}
                />
              </View>
            ) : !result ? (
              <View accessibilityLabel={BOARD_CHECK.checking} style={styles.block}>
                <Skeleton lines={4} />
              </View>
            ) : (
              <>
                <View style={styles.block} accessibilityLiveRegion="polite">
                  {groups.length ? null : <Text>{BOARD_CHECK.none}</Text>}
                  <Text variant="caption" tone="secondary">
                    {boardCheckedLine(result.checked)}
                  </Text>
                </View>
                {groups.map((g) => (
                  <View key={g.kind} style={styles.block}>
                    <Text variant="title3" accessibilityRole="header">
                      {g.title}
                    </Text>
                    {g.items.map((f) =>
                      f.element_ids.length ? (
                        <Pressable
                          key={f.id}
                          accessibilityRole="button"
                          accessibilityHint={BOARD_CHECK.hint}
                          onPress={() => onSelect(f.element_ids)}
                          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                        >
                          <Text>{boardFindingText(f)}</Text>
                        </Pressable>
                      ) : (
                        <View key={f.id} style={styles.row}>
                          <Text>{boardFindingText(f)}</Text>
                        </View>
                      ),
                    )}
                  </View>
                ))}
                {result.left_out ? (
                  <Text variant="caption" tone="secondary">
                    {BOARD_CHECK.leftOut(result.left_out)}
                  </Text>
                ) : null}
                {notCounted ? (
                  <Text variant="caption" tone="secondary">
                    {notCounted}
                  </Text>
                ) : null}
                {result.palette_source === 'images' && result.checked.includes('colours') ? (
                  <Text variant="caption" tone="secondary">
                    {BOARD_CHECK.stricter}
                  </Text>
                ) : null}
              </>
            )}
          </>
        )}
      </ScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  block: { marginTop: space[16], gap: space[4] },
  rooms: { gap: space[8], paddingVertical: space[8] },
  row: { minHeight: 44, justifyContent: 'center', paddingVertical: space[8] },
  pressed: { backgroundColor: color.surfaceSelected },
});
