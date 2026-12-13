import type { PlanScene } from '@tatva/contracts';
import {
  analysePlan,
  furnitureFootprint,
  pointAt,
  roomSides,
  type PlanCommand,
  type Point,
  type SimpleUnits,
} from '@tatva/design';
import { useMemo, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector, type PanGesture } from 'react-native-gesture-handler';
import Svg, { G, Line, Path, Polygon, Text as SvgText } from 'react-native-svg';
import { Button } from '@/components/Button';
import { Text } from '@/components/Text';
import { color, radius, size, space } from '@/theme';
import {
  alongWallNormal,
  moveRoomCommand,
  moveWallCommand,
  roomEdgeCommand,
  snapToStep,
  stepText,
} from '@/lib/plan-edit';
import { piecesOnLevel } from '@/lib/plan-furniture';
import type { RoomRow } from '@/lib/plan-view-model';
import { PLAN_EDIT } from '../plan-edit/copy';
import { PLAN_APP } from './copy';

/**
 * DS-041 item 6 (BF-151): the 2D plan of one floor. Walls, doors with their swing arcs, windows
 * and room fills come from the engine's analysis (`analysePlan`); each room shows its name and
 * size when it fits. Pinch to zoom and drag to pan (the installed gesture handler, no new native
 * module); "Fit" puts the whole floor back. Tapping a room selects it (for "this room" in the
 * sheet and for the room list).
 *
 * Design parity P4.1 (tracker decision 3 supersedes the read-only rule of D-BF-1512 and
 * D-BF-1517): with `edit` the plan also offers editing. The BF-151 record gives no reason for
 * read-only beyond "on a laptop or tablet for now" (D-BF-1511); the editing is built against the
 * likely one, a one-finger edit landing wrong on a small screen:
 * - nothing moves from a plain drag: a person first selects a room or a wall, and only then do
 *   handles appear; a drag anywhere else still pans;
 * - each handle is at least the 44 pt touch target in screen space, whatever the zoom, and a side
 *   handle is drawn only where the side is long enough on screen to hold it;
 * - a drag snaps to the chosen step and says what it will do while it moves; the step buttons
 *   (in the editor) send the very same command;
 * - something locked shows no handle at all.
 * This view never saves: it hands each finished drag to `edit.onCommand` as a `PlanCommand`.
 */

/** Editing, for an owner or editor in the plan editor. Left out, the plan is view only. */
export interface PlanEditing {
  selectedWallId: string | null;
  onSelectWall: (id: string | null) => void;
  /** Whether a room's geometry may change (no layer lock, no kept lock). */
  canEditRoom: (id: string) => boolean;
  canEditWall: (id: string) => boolean;
  stepMm: number;
  units: SimpleUnits;
  onCommand: (cmd: PlanCommand) => void;
}

/**
 * Design parity P2.13 (066): furniture on the floor, behind `plan_app_furniture`. Each piece is its
 * footprint; a tap selects it (the editor also lists the room's pieces in 44 pt rows, so a small
 * piece never needs a precise tap). Left out, no furniture is drawn, as before.
 */
export interface PlanFurnitureView {
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}

type HandleKind =
  | { kind: 'room'; roomId: string; name: string }
  | { kind: 'side'; roomId: string; wallId: string; index: number; normal: Point }
  | { kind: 'wall'; wallId: string };
type Handle = HandleKind & { key: string; at: Point };
type Drag = { key: string; dx: number; dy: number };

const ROOM_FILL = color.bgSubtle;
const ROOM_FILL_SELECTED = color.surfaceSelected;
const WALL = color.textPrimary;
const WINDOW = color.infoText;
const SELECTED = color.actionPrimary;
const PIECE_FILL = color.surfaceCard;
const PIECE_LINE = color.textSecondary;
const PAD_MM = 600;
const MIN_SCALE = 1;
const MAX_SCALE = 6;

type View2 = { s: number; tx: number; ty: number };
const FIT: View2 = { s: 1, tx: 0, ty: 0 };

export function PlanView2D({
  plan,
  levelId,
  rows,
  selectedRoomId,
  onSelectRoom,
  edit,
  furniture,
}: {
  plan: PlanScene;
  levelId: string;
  rows: readonly RoomRow[];
  selectedRoomId: string | null;
  onSelectRoom: (id: string | null) => void;
  edit?: PlanEditing;
  furniture?: PlanFurnitureView;
}) {
  const [width, setWidth] = useState(0);
  const [view, setView] = useState<View2>(FIT);
  const [start, setStart] = useState<View2>(FIT);
  const [drag, setDrag] = useState<Drag | null>(null);
  const an = useMemo(() => analysePlan(plan, levelId), [plan, levelId]);
  const box = useMemo(() => {
    const xs: number[] = [];
    const ys: number[] = [];
    for (const g of an.walls.values()) {
      xs.push(g.a.x, g.b.x);
      ys.push(g.a.y, g.b.y);
    }
    if (!xs.length) return null;
    const minX = Math.min(...xs) - PAD_MM;
    const minY = Math.min(...ys) - PAD_MM;
    return { minX, minY, w: Math.max(...xs) + PAD_MM - minX, h: Math.max(...ys) + PAD_MM - minY };
  }, [an]);
  const height = box && width ? Math.min((width * box.h) / box.w, width * 1.4) : space[80] * 3;
  const mmPerPx = box && width ? Math.max(box.w / width, box.h / height) : 1;
  const font = 13 * mmPerPx;

  const pinch = Gesture.Pinch()
    .runOnJS(true)
    .onStart(() => setStart(view))
    .onUpdate((e) =>
      setView({ ...start, s: Math.min(MAX_SCALE, Math.max(MIN_SCALE, start.s * e.scale)) }),
    );
  const pan = Gesture.Pan()
    .runOnJS(true)
    .minDistance(8)
    .onStart(() => setStart(view))
    .onUpdate((e) =>
      setView((v) => ({ ...v, tx: start.tx + e.translationX, ty: start.ty + e.translationY })),
    );
  const gesture = Gesture.Simultaneous(pinch, pan);

  // Plan millimetres to screen points: the SVG's "meet" fit, then the zoom and pan transform
  // (React Native scales about the view's centre).
  const k = 1 / mmPerPx;
  const toScreen = (p: Point): Point => {
    if (!box || !width) return { x: 0, y: 0 };
    const ox = (width - box.w * k) / 2;
    const oy = (height - box.h * k) / 2;
    const sx = ox + (p.x - box.minX) * k;
    const sy = oy + (p.y - box.minY) * k;
    return {
      x: width / 2 + view.tx + view.s * (sx - width / 2),
      y: height / 2 + view.ty + view.s * (sy - height / 2),
    };
  };
  const handles = useMemo((): Handle[] => {
    if (!edit) return [];
    const out: Handle[] = [];
    if (selectedRoomId && edit.canEditRoom(selectedRoomId)) {
      const g = an.rooms.find((x) => x.room.id === selectedRoomId);
      if (g?.polygon) {
        const xs = g.polygon.map((p) => p.x);
        const ys = g.polygon.map((p) => p.y);
        const at = {
          x: (Math.max(...xs) + Math.min(...xs)) / 2,
          y: (Math.max(...ys) + Math.min(...ys)) / 2,
        };
        out.push({ key: 'room', kind: 'room', roomId: g.room.id, name: g.room.name, at });
        for (const side of roomSides(an, g.room.id)) {
          // A side handle only where the side holds two touch targets on screen.
          if (side.length_mm * k * view.s < size.target * 2) continue;
          out.push({
            key: `side-${side.index}`,
            kind: 'side',
            roomId: g.room.id,
            wallId: side.wall_id,
            index: side.index,
            normal: side.normal,
            at: { x: (side.a.x + side.b.x) / 2, y: (side.a.y + side.b.y) / 2 },
          });
        }
      }
    }
    if (edit.selectedWallId && edit.canEditWall(edit.selectedWallId)) {
      const w = an.walls.get(edit.selectedWallId);
      if (w)
        out.push({
          key: 'wall',
          kind: 'wall',
          wallId: w.wall.id,
          at: { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 },
        });
    }
    return out;
  }, [edit, selectedRoomId, an, k, view.s]);

  /** The command a drag of `h` by screen points (dx, dy) would send, or null when it rounds to 0. */
  const dragCommand = (h: Handle, dxPt: number, dyPt: number): PlanCommand | null => {
    if (!edit) return null;
    const dx = dxPt / (view.s * k);
    const dy = dyPt / (view.s * k);
    const step = edit.stepMm;
    if (h.kind === 'room') {
      const x = snapToStep(dx, step);
      const y = snapToStep(dy, step);
      return x || y ? moveRoomCommand(h.roomId, x, y) : null;
    }
    if (h.kind === 'side') {
      const delta = snapToStep(dx * h.normal.x + dy * h.normal.y, step);
      return delta ? roomEdgeCommand(h.roomId, h.wallId, delta) : null;
    }
    return moveWallCommand(an, h.wallId, alongWallNormal(an, h.wallId, dx, dy), step);
  };
  const dragWords = (cmd: PlanCommand | null): string | null => {
    if (!edit || !cmd) return null;
    const t = (mm: number) => stepText(mm, edit.units);
    if (cmd.type === 'move_room') return PLAN_EDIT.dragRoom(t(cmd.dx_mm), t(cmd.dy_mm));
    if (cmd.type === 'move_room_edge') return PLAN_EDIT.dragSide(cmd.delta_mm > 0, t(cmd.delta_mm));
    if (cmd.type === 'move_wall') return PLAN_EDIT.dragWall(t(Math.hypot(cmd.dx_mm, cmd.dy_mm)));
    return null;
  };
  const handlePan = (h: Handle): PanGesture =>
    Gesture.Pan()
      .runOnJS(true)
      .withTestId(`plan-handle-${h.key}`)
      .minDistance(1)
      .blocksExternalGesture(pan, pinch)
      .onUpdate((e) => setDrag({ key: h.key, dx: e.translationX, dy: e.translationY }))
      .onEnd((e, success) => {
        setDrag(null);
        if (!success) return;
        const cmd = dragCommand(h, e.translationX, e.translationY);
        if (cmd) edit?.onCommand(cmd);
      })
      .onFinalize(() => setDrag(null));
  const active = drag ? handles.find((h) => h.key === drag.key) : undefined;
  const live = active && drag ? dragWords(dragCommand(active, drag.dx, drag.dy)) : null;
  const wallHit = Math.max(1, ((size.target / 2) * mmPerPx) / view.s);

  const label = `Plan of ${plan.name}, ${rows.length} rooms. ${PLAN_APP.roomList} has every room in words.`;
  const pts = (ps: readonly { x: number; y: number }[]) => ps.map((p) => `${p.x},${p.y}`).join(' ');

  return (
    <View style={styles.frame}>
      <GestureDetector gesture={gesture}>
        <View
          style={[styles.box, { height }]}
          onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
          accessible
          accessibilityLabel={label}
          testID="plan-2d"
        >
          {box && width ? (
            <View
              style={{
                transform: [{ translateX: view.tx }, { translateY: view.ty }, { scale: view.s }],
              }}
            >
              <Svg
                width={width}
                height={height}
                viewBox={`${box.minX} ${box.minY} ${box.w} ${box.h}`}
              >
                {an.rooms.map((g) =>
                  g.polygon ? (
                    <Polygon
                      key={g.room.id}
                      points={pts(g.polygon)}
                      fill={g.room.id === selectedRoomId ? ROOM_FILL_SELECTED : ROOM_FILL}
                      stroke={edit && g.room.id === selectedRoomId ? SELECTED : undefined}
                      strokeWidth={edit && g.room.id === selectedRoomId ? mmPerPx * 3 : undefined}
                      onPress={() => onSelectRoom(g.room.id === selectedRoomId ? null : g.room.id)}
                      testID={`plan-room-${g.room.id}`}
                    />
                  ) : null,
                )}
                {furniture
                  ? piecesOnLevel(plan, levelId).map((f) => {
                      const on = f.id === furniture.selectedId;
                      return (
                        <Polygon
                          key={`piece-${f.id}`}
                          points={pts(furnitureFootprint(f))}
                          fill={on ? ROOM_FILL_SELECTED : PIECE_FILL}
                          stroke={on ? SELECTED : PIECE_LINE}
                          strokeWidth={mmPerPx * (on ? 3 : 1.5)}
                          onPress={() => furniture.onSelect(on ? null : f.id)}
                          testID={`plan-piece-${f.id}`}
                        />
                      );
                    })
                  : null}
                {[...an.walls.values()].map((g) => (
                  <Line
                    key={g.wall.id}
                    x1={g.a.x}
                    y1={g.a.y}
                    x2={g.b.x}
                    y2={g.b.y}
                    stroke={edit?.selectedWallId === g.wall.id ? SELECTED : WALL}
                    strokeWidth={g.wall.thickness_mm}
                    strokeLinecap="square"
                  />
                ))}
                {edit
                  ? [...an.walls.values()].map((g) => (
                      // A wider, invisible line over each wall, so a finger can select it.
                      <Line
                        key={`${g.wall.id}-hit`}
                        x1={g.a.x}
                        y1={g.a.y}
                        x2={g.b.x}
                        y2={g.b.y}
                        stroke={WALL}
                        strokeOpacity={0}
                        strokeWidth={Math.max(g.wall.thickness_mm, wallHit)}
                        onPress={() =>
                          edit.onSelectWall(edit.selectedWallId === g.wall.id ? null : g.wall.id)
                        }
                        testID={`plan-wall-${g.wall.id}`}
                      />
                    ))
                  : null}
                {an.openings.map((o) => {
                  const w = o.wall;
                  if (!w || !o.fits) return null;
                  const half = o.opening.width_mm / 2;
                  const a = pointAt(w, o.opening.offset_mm - half);
                  const b = pointAt(w, o.opening.offset_mm + half);
                  const gap = (
                    <Line
                      key={`${o.opening.id}-gap`}
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke={o.opening.kind === 'window' ? WINDOW : color.bgPage}
                      strokeWidth={w.wall.thickness_mm + 2}
                    />
                  );
                  if (
                    o.opening.kind !== 'door' ||
                    o.opening.swing === 'none' ||
                    o.opening.swing === 'sliding'
                  )
                    return <G key={o.opening.id}>{gap}</G>;
                  // The leaf hinges at one jamb and swings into the side the plan names.
                  const hinge = o.opening.swing === 'left' ? a : b;
                  const free = o.opening.swing === 'left' ? b : a;
                  const n = { x: -w.dir.y * o.opening.side, y: w.dir.x * o.opening.side };
                  const leaf = {
                    x: hinge.x + n.x * o.opening.width_mm,
                    y: hinge.y + n.y * o.opening.width_mm,
                  };
                  return (
                    <G key={o.opening.id}>
                      {gap}
                      <Line
                        x1={hinge.x}
                        y1={hinge.y}
                        x2={leaf.x}
                        y2={leaf.y}
                        stroke={WALL}
                        strokeWidth={mmPerPx * 1.5}
                      />
                      <Path
                        d={`M ${leaf.x} ${leaf.y} A ${o.opening.width_mm} ${o.opening.width_mm} 0 0 ${o.opening.side === (o.opening.swing === 'left' ? 1 : -1) ? 1 : 0} ${free.x} ${free.y}`}
                        stroke={WALL}
                        strokeWidth={mmPerPx}
                        fill="none"
                      />
                    </G>
                  );
                })}
                {an.rooms.map((g) => {
                  if (!g.polygon) return null;
                  const row = rows.find((r) => r.id === g.room.id);
                  const xs = g.polygon.map((p) => p.x);
                  const ys = g.polygon.map((p) => p.y);
                  const rw = Math.max(...xs) - Math.min(...xs);
                  const cx = (Math.max(...xs) + Math.min(...xs)) / 2;
                  const cy = (Math.max(...ys) + Math.min(...ys)) / 2;
                  // A label is drawn only where it fits; the room list always has it.
                  if (rw < font * 6) return null;
                  return (
                    <G key={`${g.room.id}-label`}>
                      <SvgText
                        x={cx}
                        y={cy}
                        fontSize={font}
                        fill={color.textPrimary}
                        textAnchor="middle"
                      >
                        {g.room.name}
                      </SvgText>
                      {row?.area ? (
                        <SvgText
                          x={cx}
                          y={cy + font * 1.3}
                          fontSize={font * 0.85}
                          fill={color.textSecondary}
                          textAnchor="middle"
                        >
                          {row.estimated ? `${row.area} est.` : row.area}
                        </SvgText>
                      ) : null}
                    </G>
                  );
                })}
              </Svg>
            </View>
          ) : null}
          {box && width
            ? handles.map((h) => {
                const p = toScreen(h.at);
                const moving = drag?.key === h.key ? drag : null;
                const label =
                  h.kind === 'room'
                    ? PLAN_EDIT.handleRoom(h.name)
                    : h.kind === 'side'
                      ? PLAN_EDIT.handleSide(h.index)
                      : PLAN_EDIT.handleWall;
                return (
                  <GestureDetector key={h.key} gesture={handlePan(h)}>
                    <View
                      style={[
                        styles.handle,
                        h.kind === 'room' ? styles.handleMove : null,
                        {
                          left: p.x - size.target / 2 + (moving?.dx ?? 0),
                          top: p.y - size.target / 2 + (moving?.dy ?? 0),
                        },
                      ]}
                      accessible
                      accessibilityLabel={label}
                      accessibilityHint={PLAN_EDIT.handleHint}
                      testID={`plan-handle-${h.key}`}
                    >
                      <View style={styles.handleDot} />
                    </View>
                  </GestureDetector>
                );
              })
            : null}
          {live ? (
            <View style={styles.live} pointerEvents="none" testID="plan-drag-live">
              <Text variant="label">{live}</Text>
            </View>
          ) : null}
        </View>
      </GestureDetector>
      <Button
        label={PLAN_APP.fit}
        variant="secondary"
        size="md"
        fullWidth={false}
        onPress={() => setView(FIT)}
        accessibilityLabel="Fit the whole plan on screen"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { gap: space[8], alignItems: 'flex-start' },
  box: {
    width: '100%',
    overflow: 'hidden',
    backgroundColor: color.bgPage,
    borderColor: color.borderSubtle,
    borderWidth: 1,
    borderRadius: radius.tile,
  },
  handle: {
    position: 'absolute',
    width: size.target,
    height: size.target,
    borderRadius: radius.round,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.surfaceCard,
    borderWidth: size.indicator,
    borderColor: color.actionPrimary,
  },
  handleMove: { backgroundColor: color.surfaceSelected },
  handleDot: {
    width: space[8],
    height: space[8],
    borderRadius: radius.round,
    backgroundColor: color.actionPrimary,
  },
  live: {
    position: 'absolute',
    top: space[8],
    left: space[8],
    paddingHorizontal: space[8],
    paddingVertical: space[4],
    backgroundColor: color.surfaceCard,
    borderRadius: radius.xs,
  },
});
