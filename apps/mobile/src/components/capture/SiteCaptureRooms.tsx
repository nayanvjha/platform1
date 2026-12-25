import type { CaptureRoomSummary, PlanDetail } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { ApiError } from '@/lib/api';
import { useLoad } from '@/lib/design';
import { featureOn, useFeatures } from '@/lib/features';
import { planUnits, roomRows } from '@/lib/plan-view-model';
import { plansApi } from '@/lib/plans';
import { useReloadOnReturn } from '@/lib/reload-on-return';
import { photoUri, siteCaptureApi, sizeWords } from '@/lib/site-capture';
import { color, radius, size, space } from '@/theme';
import { Button } from '../Button';
import { AddRoomSheet } from '../projects/ProjectRooms';
import { PushedScreen } from '../PushedScreen';
import { Banner, Skeleton, useOffline } from '../States';
import { Text } from '../Text';
import { roomWord } from '@/lib/requirement-words';
import { CAPTURE } from './capture-copy';
import { NoSizeChip, StateChip } from './StateChip';

const enc = encodeURIComponent;

/**
 * Design parity P2.10, screens 106 (rooms list), 107 (add a room) and 111 (view only).
 *
 * The rooms are the plan's own (`GET /plans/{id}/site-capture`, tracker decision 6), each with its
 * newest photo, photo count and measured size ("4 200 by 3 600 mm") and how it was measured.
 * "Add a room" reuses the hub's sheet (P2.9: the engine's `add_room`, saved with `PUT /plans/{id}`),
 * so a captured room is always a plan room. A viewer or commenter sees the same list with the
 * "View only" banner and no add button (111); the plan's view-only link is made in the hub (P2.9).
 */
export function SiteCaptureRooms({ planId }: { planId: string }) {
  const offline = useOffline();
  const list = useLoad(() => siteCaptureApi.list(planId), `site-capture:${planId}`);
  // Back from a room: its photos and sizes may have changed.
  useReloadOnReturn(list.reload);
  const data = list.data;
  const writable = data ? data.my_role === 'owner' || data.my_role === 'editor' : false;
  // The plan itself, only for "Add a room" (owners and editors).
  const plan = useLoad(
    () => (writable ? plansApi.get(planId) : Promise.resolve(null)),
    `site-capture-plan:${planId}:${writable}`,
  );
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const scaleGate = featureOn(useFeatures(), 'mvx_plan_scale_gate');
  const rows = useMemo(
    () =>
      plan.data ? roomRows(plan.data.scene, planUnits(plan.data.scene), [], { scaleGate }) : [],
    [scaleGate, plan.data],
  );

  if (!data) {
    const gone = list.error instanceof ApiError && list.error.status === 404;
    return (
      <PushedScreen title={CAPTURE.title}>
        {list.error ? (
          <View style={styles.pad} testID="capture-error">
            <Banner
              tone="neutral"
              title={gone ? CAPTURE.notAvailable : offline ? CAPTURE.offline : CAPTURE.loadFailed}
            />
            {gone ? null : (
              <Button label={CAPTURE.tryAgain} variant="secondary" onPress={list.reload} />
            )}
          </View>
        ) : (
          <View style={styles.pad} accessibilityLabel={CAPTURE.loading}>
            <Skeleton preset="row" />
            <Skeleton preset="row" />
          </View>
        )}
      </PushedScreen>
    );
  }

  const viewOnly = !writable;
  return (
    <PushedScreen title={CAPTURE.title}>
      <Text variant="caption" tone="secondary" testID="capture-plan-title">
        {data.plan_title}
      </Text>
      {viewOnly ? (
        <View style={styles.viewOnly} testID="capture-view-only" accessible>
          <Icon name="show" size={size.iconMd} color={color.textPrimary} />
          <Text variant="body" style={styles.flex}>
            <Text variant="label">{CAPTURE.viewOnly}</Text>{' '}
            {data.owner_first_name
              ? CAPTURE.sharedBy(data.owner_first_name)
              : CAPTURE.sharedByOwner}
          </Text>
        </View>
      ) : null}
      <View style={styles.heading}>
        <Text variant="title1" accessibilityRole="header" testID="capture-heading">
          {CAPTURE.heading}{' '}
          <Text variant="body" tone="tertiary">
            {CAPTURE.count(data.rooms.length)}
          </Text>
        </Text>
      </View>
      {notice ? <Banner tone="neutral" title={notice} /> : null}
      {data.rooms.length === 0 ? (
        <Text variant="body" tone="secondary" testID="capture-empty">
          {CAPTURE.noRooms}
        </Text>
      ) : (
        <View testID="capture-rooms">
          {data.rooms.map((r) => (
            <RoomRow
              key={r.room_id}
              room={r}
              showChevron={!viewOnly}
              onPress={() =>
                router.push(`/plans/capture/${enc(planId)}/${enc(r.room_id)}` as never)
              }
            />
          ))}
        </View>
      )}
      <View style={styles.footer}>
        {writable ? (
          <Button
            label={CAPTURE.addRoom}
            icon="add"
            variant="secondary"
            disabled={offline || !plan.data || rows.length === 0}
            reason={offline ? CAPTURE.offline : undefined}
            onPress={() => {
              setNotice(null);
              setAdding(true);
            }}
            testID="capture-add-room"
          />
        ) : null}
        <Text variant="body" tone="secondary" testID="capture-rule">
          {CAPTURE.rule}
        </Text>
      </View>
      {adding && plan.data ? (
        <AddRoomSheet
          plan={plan.data}
          rows={rows}
          projectName={data.plan_title}
          onClose={() => setAdding(false)}
          onSaved={(next: PlanDetail, name: string) => {
            plan.setData(next);
            setAdding(false);
            setNotice(`${name} added.`);
            list.reload();
          }}
          onConflict={() => {
            setAdding(false);
            plan.reload();
            list.reload();
          }}
        />
      ) : null}
    </PushedScreen>
  );
}

/** One room: its newest photo (or a camera on the subtle ground), name, size, photos and state. */
function RoomRow({
  room,
  showChevron,
  onPress,
}: {
  room: CaptureRoomSummary;
  showChevron: boolean;
  onPress: () => void;
}) {
  const uri = photoUri(room.cover);
  const sized = sizeWords(room.length_mm, room.width_mm);
  const photos = CAPTURE.photos(room.photo_count);
  return (
    <Pressable
      hitSlop={space[2]}
      accessibilityRole="button"
      accessibilityLabel={[roomWord(room.name), sized ?? CAPTURE.noSize, photos].join(', ')}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
      testID={`capture-room-${room.room_id}`}
    >
      {uri ? (
        <Image source={{ uri }} style={styles.thumb} accessibilityIgnoresInvertColors />
      ) : (
        <View style={[styles.thumb, styles.thumbEmpty]}>
          <Icon name="camera" size={sizeIcon} color={color.textSecondary} />
        </View>
      )}
      <View style={styles.flex}>
        <Text variant="bodyLg" style={styles.name}>
          {roomWord(room.name)}
        </Text>
        {sized ? (
          <Text variant="body" tone="secondary">
            {sized}
          </Text>
        ) : null}
        <Text variant="body" tone="secondary">
          {photos}
        </Text>
      </View>
      {room.size_state ? <StateChip state={room.size_state} /> : <NoSizeChip />}
      {showChevron ? (
        <Icon name="chevron-right" size={sizeIcon} color={color.textTertiary} />
      ) : null}
    </Pressable>
  );
}

const sizeIcon = size.iconMd;
const THUMB = space[48] + space[16];

const styles = StyleSheet.create({
  pad: { gap: space[12] },
  flex: { flex: 1 },
  name: { fontWeight: '600' },
  viewOnly: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    padding: space[12],
    borderRadius: radius.card,
    backgroundColor: color.neutralBg,
  },
  heading: {
    paddingTop: space[8],
    paddingBottom: space[12],
    borderBottomWidth: size.hairline,
    borderBottomColor: color.borderSubtle,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    paddingVertical: space[16],
    borderBottomWidth: size.hairline,
    borderBottomColor: color.borderSubtle,
    minHeight: size.target,
  },
  rowPressed: { backgroundColor: color.bgSubtle },
  thumb: { width: THUMB, height: THUMB, borderRadius: radius.img },
  thumbEmpty: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.bgSunken,
  },
  footer: { gap: space[16], paddingTop: space[8] },
});
