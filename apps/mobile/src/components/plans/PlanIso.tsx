import type { PlanScene } from '@tatva/contracts';
import {
  orbitRoomAt,
  PLAN_ORBIT_DEFAULT,
  planOrbitFaces,
  planOrbitFit,
  planOrbitModel,
  wrapYaw,
  type PlanOrbitFace,
  type PlanOrbitView,
} from '@tatva/design';
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Svg, { Path, Polygon } from 'react-native-svg';
import { Button } from '@/components/Button';
import { Banner } from '@/components/States';
import { Text } from '@/components/Text';
import {
  chooseDetail,
  readDeviceProfile,
  recordFrame,
  startFrames,
  type DeviceProfile,
  type Detail,
  type FrameClock,
} from '@/lib/plan-3d-tier';
import {
  orbitAfterDrag,
  panAfterDrag,
  SCREEN_HOME,
  screenToView,
  zoomAfterPinch,
  type Frame3D,
  type Screen3D,
} from '@/lib/plan-orbit';
import { color, radius, space } from '@/theme';
import { PLAN_3D } from '../plan-edit/copy';
import { PLAN_APP } from './copy';

/**
 * DS-041 items 8 and 9 (BF-151) built the phone's 3D view as quarter turns of an isometric
 * massing view. Design parity P4.2 (065 3D variant, tracker decision 3) makes it a free orbit:
 * a one-finger drag turns and tilts, a pinch zooms, a two-finger drag moves, and a tap on a floor
 * selects that room. Still drawn with `react-native-svg` and `react-native-gesture-handler` only
 * (no new native module), so it ships as an app update on the current store build.
 *
 * The geometry is the engine's (`planOrbitModel` once per plan and level, `planOrbitFaces` per
 * view); this file never changes the plan. In the editor the selected room is the editor's, and
 * every edit stays with the editor's step buttons and its one Save (`PlanEditScreen`).
 *
 * Detail: a low-end phone, a very large plan or slow frames during a drag open the simpler view
 * (solid walls only, drawn as outlines); a person can switch either way. The Turn buttons stay
 * as quarter turns for anyone who cannot drag. A plan over DS-041's face cap shows the "too large"
 * message instead of drawing, as before.
 */
export function PlanIso({
  plan,
  levelId,
  selectedRoomId,
  onSelectRoom,
  editing = false,
  profile: profileIn,
}: {
  plan: PlanScene;
  levelId: string;
  /** The editor's selected room; without it the view keeps its own (a highlight only). */
  selectedRoomId?: string | null;
  onSelectRoom?: (id: string | null) => void;
  editing?: boolean;
  /** The phone's profile; read from `expo-device` when not given. */
  profile?: DeviceProfile;
}) {
  const [width, setWidth] = useState(0);
  const [view, setView] = useState<PlanOrbitView>(PLAN_ORBIT_DEFAULT);
  const [screen, setScreen] = useState<Screen3D>(SCREEN_HOME);
  const [pick, setPick] = useState<Detail | null>(null);
  const [slow, setSlow] = useState(false);
  const [ownRoom, setOwnRoom] = useState<string | null>(null);
  const profile = useMemo(() => profileIn ?? readDeviceProfile(), [profileIn]);

  const full = useMemo(() => planOrbitModel(plan, levelId), [plan, levelId]);
  const auto: Detail = slow ? 'reduced' : chooseDetail(profile, full.count);
  const want: Detail = pick ?? auto;
  const reduced = useMemo(
    () => (want === 'reduced' ? planOrbitModel(plan, levelId, { reduced: true }) : null),
    [plan, levelId, want],
  );
  const model = reduced ?? full;
  const faces = useMemo(() => planOrbitFaces(model, view), [model, view]);
  const fit = useMemo(() => planOrbitFit(model), [model]);
  const height = width ? Math.min((width * fit.h) / fit.w, width * 1.2) : space[80] * 3;
  const frame: Frame3D = { fit, width, height };

  const selected = onSelectRoom ? (selectedRoomId ?? null) : ownRoom;
  const select = (id: string | null) => (onSelectRoom ? onSelectRoom(id) : setOwnRoom(id));

  // Gesture callbacks read the newest values through refs (a drag outlives a render).
  const live = useRef({ view, screen, frame, model, want, pick });
  useEffect(() => {
    live.current = { view, screen, frame, model, want, pick };
  });
  // Each gesture keeps its own start: a pinch and a two-finger move run together.
  const orbitStart = useRef(view);
  const pinchStart = useRef(screen.zoom);
  const moveStart = useRef({ tx: screen.tx, ty: screen.ty });
  const timing = useRef<FrameClock>({ last: 0, gaps: [] });

  // The gesture callbacks below run on touch events, not during render; the React compiler rule
  // cannot see that through the gesture-handler builder chain (the same note as CanvasScreen).
  /* eslint-disable react-hooks/refs */

  const orbit = Gesture.Pan()
    .runOnJS(true)
    .withTestId('plan-3d-orbit')
    .maxPointers(1)
    .minDistance(8)
    .onStart(() => {
      orbitStart.current = live.current.view;
      timing.current = startFrames();
    })
    .onUpdate((e) => {
      const next = orbitAfterDrag(orbitStart.current, e.translationX, e.translationY);
      const now = live.current.view;
      if (next.yaw_deg !== now.yaw_deg || next.pitch_deg !== now.pitch_deg) setView(next);
      // Slow frames on the full view switch to the simpler view for the rest of the visit,
      // unless the person chose the full view themselves.
      const tooSlow = recordFrame(timing.current);
      if (tooSlow && live.current.want === 'full' && live.current.pick === null) setSlow(true);
    });
  const pinch = Gesture.Pinch()
    .runOnJS(true)
    .withTestId('plan-3d-pinch')
    .onStart(() => {
      pinchStart.current = live.current.screen.zoom;
    })
    .onUpdate((e) => {
      const f = live.current.frame;
      // Zooming out keeps the middle of the view on the frame (the move is clamped again).
      setScreen((s) =>
        panAfterDrag(
          { ...s, zoom: zoomAfterPinch(pinchStart.current, e.scale) },
          0,
          0,
          f.width,
          f.height,
        ),
      );
    });
  const move = Gesture.Pan()
    .runOnJS(true)
    .withTestId('plan-3d-move')
    .minPointers(2)
    .onStart(() => {
      const s = live.current.screen;
      moveStart.current = { tx: s.tx, ty: s.ty };
    })
    .onUpdate((e) => {
      const f = live.current.frame;
      setScreen((s) =>
        panAfterDrag(
          { zoom: s.zoom, ...moveStart.current },
          e.translationX,
          e.translationY,
          f.width,
          f.height,
        ),
      );
    });
  const tap = Gesture.Tap()
    .runOnJS(true)
    .withTestId('plan-3d-tap')
    .onEnd((e, success) => {
      if (!success || !live.current.frame.width) return;
      const { frame: f, screen: s, model: m, view: v } = live.current;
      select(orbitRoomAt(m, v, screenToView(f, s, { x: e.x, y: e.y })));
    });
  const gesture = Gesture.Simultaneous(pinch, move, Gesture.Exclusive(orbit, tap));
  /* eslint-enable react-hooks/refs */

  // DS-041's face cap stands: a plan over it shows the message in either detail.
  if (full.over_cap) return <Banner tone="info" title={PLAN_APP.tooLarge} />;
  if (!faces.length)
    return (
      <Text variant="bodyLg" tone="secondary">
        {PLAN_APP.isoEmpty}
      </Text>
    );

  const stroke = fit.w / Math.max(width, 1) / screen.zoom;
  const outline = model.reduced;
  // Outlines next to each other in the drawing order look the same as one line drawing, and one
  // is far less for the phone to update on every step of a drag than one shape per wall face.
  const shapes: (PlanOrbitFace | string)[] = [];
  for (const f of faces) {
    if (!outline || f.floor) {
      shapes.push(f);
      continue;
    }
    const d = `M${f.points.map((p) => `${p.x},${p.y}`).join('L')}Z`;
    const before = shapes.length - 1;
    const run = shapes[before];
    if (typeof run === 'string') shapes[before] = run + d;
    else shapes.push(d);
  }
  const roomName = selected ? (plan.rooms.find((r) => r.id === selected)?.name ?? null) : null;
  const turn = (by: number) => setView((v) => ({ ...v, yaw_deg: wrapYaw(v.yaw_deg + by) }));

  return (
    <View style={styles.frame}>
      <Text variant="small" tone="secondary">
        {editing ? PLAN_3D.howToEdit : PLAN_3D.howTo}
      </Text>
      <GestureDetector gesture={gesture}>
        <View
          style={[styles.box, { height }]}
          onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
          accessible
          accessibilityLabel={PLAN_3D.a11y(plan.name, roomName)}
          accessibilityValue={{
            text: `Turned ${view.yaw_deg} degrees, tilted ${view.pitch_deg} degrees, zoom ${screen.zoom.toFixed(1)}`,
          }}
          testID="plan-iso"
        >
          {width ? (
            <View
              testID="plan-3d-stage"
              style={{
                transform: [
                  { translateX: screen.tx },
                  { translateY: screen.ty },
                  { scale: screen.zoom },
                ],
              }}
            >
              <Svg
                width={width}
                height={height}
                viewBox={`${fit.minX} ${fit.minY} ${fit.w} ${fit.h}`}
              >
                {shapes.map((f, i) => {
                  if (typeof f === 'string')
                    return (
                      <Path
                        key={i}
                        d={f}
                        fill="none"
                        stroke={color.borderStrong}
                        strokeWidth={stroke}
                        testID="plan-3d-outlines"
                      />
                    );
                  const isSel = f.floor && f.object_id === selected;
                  return (
                    <Polygon
                      key={i}
                      points={f.points.map((p) => `${p.x},${p.y}`).join(' ')}
                      fill={isSel ? color.surfaceSelected : f.fill}
                      fillOpacity={1 - f.shade}
                      stroke={isSel ? color.actionPrimary : color.borderStrong}
                      strokeWidth={isSel ? stroke * 3 : stroke}
                      testID={f.floor ? `plan-3d-floor-${f.object_id}` : undefined}
                    />
                  );
                })}
              </Svg>
            </View>
          ) : null}
        </View>
      </GestureDetector>
      {outline ? (
        <Text variant="small" tone="secondary" testID="plan-3d-simpler-on">
          {PLAN_3D.simplerOn}
        </Text>
      ) : null}
      <View style={styles.turns}>
        <Button
          label={PLAN_APP.turnLeft}
          variant="secondary"
          size="md"
          fullWidth={false}
          onPress={() => turn(90)}
          testID="plan-3d-turn-left"
        />
        <Button
          label={PLAN_APP.turnRight}
          variant="secondary"
          size="md"
          fullWidth={false}
          onPress={() => turn(-90)}
          testID="plan-3d-turn-right"
        />
        <Button
          label={PLAN_3D.resetView}
          variant="tertiary"
          size="md"
          fullWidth={false}
          onPress={() => {
            setView(PLAN_ORBIT_DEFAULT);
            setScreen(SCREEN_HOME);
          }}
          testID="plan-3d-reset"
        />
        <Button
          label={outline ? PLAN_3D.fuller : PLAN_3D.simpler}
          variant="tertiary"
          size="md"
          fullWidth={false}
          onPress={() => setPick(outline ? 'full' : 'reduced')}
          testID="plan-3d-detail"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { gap: space[8] },
  box: {
    width: '100%',
    overflow: 'hidden',
    backgroundColor: color.bgSubtle,
    borderRadius: radius.tile,
  },
  turns: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
});
