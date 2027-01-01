import type { PlanScene } from '@tatva/contracts';
import { wrapYaw } from '@tatva/design';
import { useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Svg, { Path } from 'react-native-svg';
import { Button } from '@/components/Button';
import { Skeleton } from '@/components/States';
import { Text } from '@/components/Text';
import { bedroomApi } from '@/lib/bedroom';
import { roomFaces, roomShapes, type RoomShapes } from '@/lib/bedroom-3d';
import { useIsOffline } from '@/lib/connection';
import { useLoad } from '@/lib/design';
import { orbitAfterDrag } from '@/lib/plan-orbit';
import { color, radius, space } from '@/theme';
import { ROOM, THREE_D } from './copy';
import { RoomWalk } from './RoomWalk';

const TILT = 30;

/** The room in 3D: asked from Tatva's server once for each version, then turned on the phone. */
export function Room3D({
  scene,
  finish,
  of,
  walk = false,
}: {
  scene: PlanScene;
  finish: string;
  of: string;
  /** One can also stand in the room and walk through it (`lab_room_walk`). */
  walk?: boolean;
}) {
  const offline = useIsOffline();
  const load = useLoad(
    () =>
      bedroomApi
        .drawing(scene, finish)
        .then(({ drawing }) => ({ of, drawing, shapes: roomShapes(drawing) })),
    of,
  );
  const drawn = load.data?.of === of ? load.data : null;
  if (drawn?.shapes)
    return (
      <View style={styles.block}>
        <Turned key={of} shapes={drawn.shapes} />
        {walk && drawn.drawing && !offline ? (
          <RoomWalk key={`walk ${of}`} drawing={drawn.drawing} />
        ) : null}
      </View>
    );
  if (drawn) return <Text tone="secondary">{THREE_D.none}</Text>;
  if (load.error)
    return (
      <View style={styles.block}>
        <Text tone="secondary">{offline ? THREE_D.offline : THREE_D.failed}</Text>
        {offline ? null : (
          <Button label={ROOM.tryAgain} variant="secondary" size="md" onPress={load.reload} />
        )}
      </View>
    );
  return (
    <View accessible accessibilityLabel={THREE_D.drawing} testID="room-3d-wait">
      <Skeleton preset="image" />
    </View>
  );
}

function Turned({ shapes }: { shapes: RoomShapes }) {
  const [view, setView] = useState({ yaw_deg: wrapYaw(shapes.yaw_deg), pitch_deg: TILT });
  const faces = useMemo(() => roomFaces(shapes, view), [shapes, view]);
  const now = useRef(view);
  const start = useRef(view);
  const look = (next: typeof view) => {
    now.current = next;
    setView(next);
  };
  // The callbacks run on touch, not during render (the same note as `PlanIso`).
  /* eslint-disable react-hooks/refs */
  const turn = Gesture.Pan()
    .runOnJS(true)
    .withTestId('room-3d-turn')
    // Up and down scrolls the page; only a sideways drag turns the room.
    .activeOffsetX([-8, 8])
    .failOffsetY([-12, 12])
    .onStart(() => {
      start.current = now.current;
    })
    .onUpdate((e) => look(orbitAfterDrag(start.current, e.translationX, e.translationY)));
  /* eslint-enable react-hooks/refs */
  const by = (deg: number) => look({ ...now.current, yaw_deg: wrapYaw(now.current.yaw_deg + deg) });
  const r = shapes.reach;
  return (
    <View style={styles.block}>
      <GestureDetector gesture={turn}>
        <View
          style={styles.stage}
          accessible
          accessibilityRole="image"
          accessibilityLabel={THREE_D.label}
          testID="room-3d"
        >
          <Svg width="100%" height="100%" viewBox={`${-r} ${-0.85 * r} ${2 * r} ${1.7 * r}`}>
            {faces.map((f, i) => (
              // The thin line in the same colour closes the hair between two shapes.
              <Path key={i} d={f.d} fill={f.fill} stroke={f.fill} strokeWidth={4} />
            ))}
          </Svg>
        </View>
      </GestureDetector>
      <Text variant="small" tone="secondary">
        {THREE_D.hint}
      </Text>
      <View style={styles.turns}>
        <Button
          label={THREE_D.left}
          variant="secondary"
          size="md"
          fullWidth={false}
          onPress={() => by(45)}
          testID="room-3d-left"
        />
        <Button
          label={THREE_D.right}
          variant="secondary"
          size="md"
          fullWidth={false}
          onPress={() => by(-45)}
          testID="room-3d-right"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: space[8] },
  stage: {
    width: '100%',
    aspectRatio: 2 / 1.7,
    overflow: 'hidden',
    borderRadius: radius.tile,
    backgroundColor: color.bgSubtle,
  },
  turns: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
});
