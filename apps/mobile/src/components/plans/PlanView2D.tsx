import type { PlanScene } from '@tatva/contracts';
import {
  analysePlan,
  areaText,
  feetInches,
  furnitureFootprint,
  metres,
  northBearingWords,
  outerExtentsOf,
  planNorth,
  pointAt,
  roomSides,
  stateOfSource,
  type PlanAnalysis,
  type PlanCommand,
  type Point,
  type SimpleUnits,
  isUnscaled,
} from '@tatva/design';
import { useLayoutEffect, useMemo, useState } from 'react';
import { Animated, Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector, type PanGesture } from 'react-native-gesture-handler';
import Svg, { Circle, G, Line, Path, Polygon, Text as SvgText } from 'react-native-svg';
import { Button } from '@/components/Button';
import { Text } from '@/components/Text';
import { color, FONT, radius, size, space } from '@/theme';
import {
  alongWallNormal,
  moveRoomCommand,
  moveWallCommand,
  roomEdgeCommand,
  snapToStep,
  stepText,
} from '@/lib/plan-edit';
import { featureOn, useFeatures } from '@/lib/features';
import { piecesInRoom, piecesOnLevel } from '@/lib/plan-furniture';
import {
  clearMiddle,
  labelExtent,
  labelBox,
  type LabelBox,
  labelBoxes,
  LINE_EM,
  roomLabel,
  SIZE_EM,
  SIZE_LETTER_EM,
  sizeLines,
} from '@/lib/plan-label';
import type { PlanMarks } from '@/lib/plan-marks';
import { planUnits, type RoomRow } from '@/lib/plan-view-model';
import { PLAN_EDIT } from '../plan-edit/copy';
import { PLAN_APP } from './copy';

/**
 * DS-041 item 6 (BF-151): the 2D plan of one floor. Walls, doors with their swing arcs, windows
 * and room fills come from the engine's analysis (`analysePlan`); each room shows its name and
 * size when it fits. The overall width and depth run along the top and the left (062), by the one
 * rule every output uses (`outerExtentsOf`), and north is shown beside Fit when the plan has it. Pinch to zoom and drag to pan (the installed gesture handler, no new native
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
  /** Left out where pieces are only shown: a tap then reaches the room under them. */
  onSelect?: (id: string | null) => void;
}

/** Design parity P2.18 (076): one comment pin, at a point of the plan in millimetres. */
export interface PlanPin {
  id: string;
  /** The pin's number, as the comment list shows it. */
  label: string;
  at: Point;
  resolved: boolean;
  /** What a screen reader says for the pin. */
  accessibilityLabel: string;
}

/**
 * Design parity P2.18 (076): comment pins over the plan. Each pin is a 44 pt marker at its point,
 * whatever the zoom; a tap selects it. With `onPlace`, a single tap on the plan gives the point it
 * landed on, in plan millimetres (a drag still pans and a pinch still zooms). Left out, no pins are
 * drawn and the plan behaves as before.
 */
export interface PlanPinsView {
  pins: readonly PlanPin[];
  selectedId: string | null;
  /** PS-02: more than one at once (the two ends of a measured length). */
  selectedIds?: readonly string[];
  onSelect: (id: string) => void;
  onPlace?: (at: Point) => void;
}

/** How the plan's millimetres sit on screen: the SVG's "meet" fit, then zoom and pan. */
export interface PlanViewGeometry {
  box: { minX: number; minY: number; w: number; h: number };
  width: number;
  height: number;
  /** Screen points per millimetre at zoom 1. */
  k: number;
  view: { s: number; tx: number; ty: number };
}

/** Plan millimetres to screen points (React Native scales about the view's centre). */
export function planToScreen(p: Point, g: PlanViewGeometry): Point {
  const ox = (g.width - g.box.w * g.k) / 2;
  const oy = (g.height - g.box.h * g.k) / 2;
  const sx = ox + (p.x - g.box.minX) * g.k;
  const sy = oy + (p.y - g.box.minY) * g.k;
  return {
    x: g.width / 2 + g.view.tx + g.view.s * (sx - g.width / 2),
    y: g.height / 2 + g.view.ty + g.view.s * (sy - g.height / 2),
  };
}

/** Screen points back to plan millimetres: the inverse of `planToScreen`. */
export function screenToPlan(p: Point, g: PlanViewGeometry): Point {
  const ox = (g.width - g.box.w * g.k) / 2;
  const oy = (g.height - g.box.h * g.k) / 2;
  const sx = (p.x - g.width / 2 - g.view.tx) / g.view.s + g.width / 2;
  const sy = (p.y - g.height / 2 - g.view.ty) / g.view.s + g.height / 2;
  return { x: g.box.minX + (sx - ox) / g.k, y: g.box.minY + (sy - oy) / g.k };
}

/** A hinged door's leaf, open: it hinges at one jamb and swings into the side the plan names. */
export function swingOf(o: PlanAnalysis['openings'][number]) {
  const { wall: w, opening: d } = o;
  if (!w || !o.fits || d.kind !== 'door' || d.swing === 'none' || d.swing === 'sliding')
    return null;
  const a = pointAt(w, d.offset_mm - d.width_mm / 2);
  const b = pointAt(w, d.offset_mm + d.width_mm / 2);
  const [hinge, free] = d.swing === 'left' ? [a, b] : [b, a];
  const n = { x: -w.dir.y * d.side * d.width_mm, y: w.dir.x * d.side * d.width_mm };
  const leaf = { x: hinge.x + n.x, y: hinge.y + n.y };
  return { hinge, free, leaf, sweep: [hinge, free, { x: free.x + n.x, y: free.y + n.y }, leaf] };
}

/** Whether the outer boxes of two outlines overlap. */
function meet(p: readonly Point[], q: readonly Point[]): boolean {
  const over = (k: 'x' | 'y') => {
    const [a, b] = [p.map((v) => v[k]), q.map((v) => v[k])];
    return Math.min(...a) < Math.max(...b) && Math.min(...b) < Math.max(...a);
  };
  return over('x') && over('y');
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
/** What a check is about: not the ink of a selection, which a wall already has. */
const MARKED = color.borderError;
/** The ring round a small marked part, on screen at zoom 1. */
const MARK_PT = 14;
const PIECE_FILL = color.surfaceCard;
const PIECE_LINE = color.textSecondary;
const PAD_MM = 600;
/** Screen points kept free along the top and the left for the overall sizes. */
const MEASURE_PT = 32;
const LABEL_PT = 13;
/** The drawing is never taller than this many times its width. */
const TALLEST = 1.6;
const MIN_SCALE = 1;
const MAX_SCALE = 6;

type View2 = { s: number; tx: number; ty: number };
const FIT: View2 = { s: 1, tx: 0, ty: 0 };

/** Never further than the plan's own edge, so it cannot be dragged or zoomed out of sight. */
export function keepInView(v: View2, width: number, height: number): View2 {
  const x = (width * (v.s - 1)) / 2;
  const y = (height * (v.s - 1)) / 2;
  return { s: v.s, tx: Math.min(x, Math.max(-x, v.tx)), ty: Math.min(y, Math.max(-y, v.ty)) };
}

/**
 * The view while fingers are moving, kept outside React: each move slides and scales the picture
 * already drawn, and the plan is drawn afresh once the fingers lift. Redrawing it on every move
 * ran at about 22 frames a second on the low-end Android phone.
 */
function liveView() {
  let at = FIT;
  // One start each: a finger that lands during a pinch must not move the pinch's own start.
  let pinchFrom = FIT;
  let panFrom = FIT;
  const s = new Animated.Value(1);
  const tx = new Animated.Value(0);
  const ty = new Animated.Value(0);
  const move = (v: View2) => {
    at = v;
    s.setValue(v.s);
    tx.setValue(v.tx);
    ty.setValue(v.ty);
  };
  return {
    transform: [{ translateX: tx }, { translateY: ty }, { scale: s }],
    now: () => at,
    beginPinch: () => {
      pinchFrom = at;
    },
    beginPan: () => {
      panFrom = at;
    },
    pinchFrom: () => pinchFrom,
    panFrom: () => panFrom,
    move,
  };
}

export function PlanView2D({
  plan,
  levelId,
  rows,
  selectedRoomId,
  onSelectRoom,
  edit,
  furniture,
  pins,
  marks,
  caption,
}: {
  plan: PlanScene;
  levelId: string;
  rows: readonly RoomRow[];
  selectedRoomId: string | null;
  onSelectRoom: (id: string | null) => void;
  edit?: PlanEditing;
  furniture?: PlanFurnitureView;
  pins?: PlanPinsView;
  /** PS-05: the parts a check is about, drawn in the marked colour. */
  marks?: PlanMarks | null;
  /** One quiet line under the drawing: which version it is (006). */
  caption?: string;
}) {
  const [width, setWidth] = useState(0);
  const [view, setView] = useState<View2>(FIT);
  const [moving] = useState(liveView);
  // Before paint, so a view set by "Fit" or by lifting the fingers never shows the old place first.
  useLayoutEffect(() => moving.move(view), [moving, view]);
  const [drag, setDrag] = useState<Drag | null>(null);
  const an = useMemo(() => analysePlan(plan, levelId), [plan, levelId]);
  const outer = useMemo(() => outerExtentsOf(an, plan), [an, plan]);
  const box = useMemo(() => {
    if (!outer) return null;
    // The strip is a size on screen, so in plan millimetres it follows the scale the plan gets.
    const mm = width
      ? Math.max(
          (outer.width_mm + 2 * PAD_MM) / (width - MEASURE_PT),
          (outer.depth_mm + 2 * PAD_MM) / (width * TALLEST - MEASURE_PT),
        )
      : 0;
    const strip = Math.max(PAD_MM, MEASURE_PT * mm);
    const minX = outer.minX - strip;
    const minY = outer.minY - strip;
    return { minX, minY, w: outer.maxX + PAD_MM - minX, h: outer.maxY + PAD_MM - minY };
  }, [outer, width]);
  const boxes = useMemo(
    () => new Map(an.rooms.flatMap((g) => (g.polygon ? [[g.room.id, labelBox(g.polygon)]] : []))),
    [an],
  );
  // What a name must not run across: the room's doors as they swing, and its drawn furniture.
  const drawsFurniture = furniture !== undefined;
  const taken = useMemo(() => {
    const sweeps = an.openings.flatMap((o) => {
      const swing = swingOf(o);
      return swing ? [swing.sweep] : [];
    });
    return new Map(
      an.rooms.map((g): [string, (readonly Point[])[]] => [
        g.room.id,
        [
          ...(drawsFurniture
            ? piecesInRoom(plan, g.room.id).map((f) => furnitureFootprint(f))
            : []),
          ...sweeps.filter((d) => g.polygon && meet(d, g.polygon)),
        ],
      ]),
    );
  }, [an, plan, drawsFurniture]);
  const height = box && width ? Math.min((width * box.h) / box.w, width * TALLEST) : space[80] * 3;
  const mmPerPx = box && width ? Math.max(box.w / width, box.h / height) : 1;
  // Labels keep one size on screen, so zooming in makes room for more of them.
  const font = (LABEL_PT * mmPerPx) / view.s;
  const say = planUnits(plan) === 'metric' ? metres : feetInches;
  const north = planNorth(plan);

  // Handles and pins sit over the plan and are placed by React, so with them each move redraws.
  const follows = edit !== undefined || pins !== undefined;
  const moveTo = (next: View2) => {
    const v = keepInView(next, width, height);
    moving.move(v);
    if (follows) setView(v);
  };
  const settle = () => setView(moving.now());
  const pinch = Gesture.Pinch()
    .runOnJS(true)
    .withTestId('plan-2d-pinch')
    .onStart(moving.beginPinch)
    .onUpdate((e) =>
      moveTo({
        ...moving.now(),
        s: Math.min(MAX_SCALE, Math.max(MIN_SCALE, moving.pinchFrom().s * e.scale)),
      }),
    )
    .onFinalize(settle);
  // Whole plan on screen: there is nowhere to pan to, so one finger scrolls the page past it.
  const pan = Gesture.Pan()
    .runOnJS(true)
    .withTestId('plan-2d-pan')
    .enabled(view.s > 1)
    .minDistance(8)
    .onStart(moving.beginPan)
    .onUpdate((e) =>
      moveTo({
        ...moving.now(),
        tx: moving.panFrom().tx + e.translationX,
        ty: moving.panFrom().ty + e.translationY,
      }),
    )
    .onFinalize(settle);
  // Plan millimetres to screen points: the SVG's "meet" fit, then the zoom and pan transform
  // (React Native scales about the view's centre).
  const k = 1 / mmPerPx;
  const geo: PlanViewGeometry | null = box && width ? { box, width, height, k, view } : null;
  const toScreen = (p: Point): Point => (geo ? planToScreen(p, geo) : { x: 0, y: 0 });
  // P2.18: while a pin is being placed, a single tap gives its point (pans and pinches still work).
  const onPlace = pins?.onPlace;
  const place = Gesture.Tap()
    .runOnJS(true)
    .withTestId('plan-place-pin')
    .onEnd((e, success) => {
      if (!success || !geo || !onPlace) return;
      onPlace(screenToPlan({ x: e.x, y: e.y }, geo));
    });
  const gesture = onPlace
    ? Gesture.Simultaneous(pinch, pan, place)
    : Gesture.Simultaneous(pinch, pan);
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

  // The open floor in each room. The round handles keep one size on screen, so they take more of the
  // plan when it is small, and only the rooms they touch are worked out again as it is zoomed.
  const openFloor = useMemo(
    () =>
      new Map(
        an.rooms.flatMap((g) => {
          const t = taken.get(g.room.id);
          return g.polygon && t?.length ? [[g.room.id, labelBoxes(g.polygon, t)]] : [];
        }),
      ),
    [an, taken],
  );
  // Comment pins (076) are drawn over the plan at one size on screen, as the handles are.
  const pinList = pins?.pins;
  const underMarks = useMemo(() => {
    const half = size.target / 2 / (k * view.s);
    const square = ({ at }: { at: Point }) =>
      [-1, 1].flatMap((dx) =>
        [-dx, dx].map((dy) => ({ x: at.x + dx * half, y: at.y + dy * half })),
      );
    const held = handles.map(square);
    const pinned = (pinList ?? []).map(square);
    return new Map(
      an.rooms.flatMap((g) => {
        const { polygon } = g;
        if (!polygon) return [];
        const own = held.filter((q) => meet(q, polygon));
        const ownPins = pinned.filter((q) => meet(q, polygon));
        if (!own.length && !ownPins.length) return [];
        const t = taken.get(g.room.id) ?? [];
        return [
          [
            g.room.id,
            {
              clear: labelBoxes(polygon, [...t, ...own, ...ownPins]),
              pins: ownPins,
            },
          ],
        ] as const;
      }),
    );
  }, [an, taken, handles, pinList, k, view.s]);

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

  // "est." until every wall of the floor is measured, as on the printed sheets (D-DS-214).
  const unmeasured = [...an.walls.values()].some(
    (g) => stateOfSource(g.wall.length.source) === 'estimated',
  );
  // PS-02: an uncalibrated plan has no overall size; a scaled one names each size's basis.
  const scaleGate = featureOn(useFeatures(), 'mvx_plan_scale_gate');
  const unscaled = scaleGate && isUnscaled(plan, levelId);
  const overall =
    outer && !unscaled
      ? [outer.width_mm, outer.depth_mm].map((mm) => `${say(mm)}${unmeasured ? ' est.' : ''}`)
      : null;
  // PS-04: said only when every room is closed by walls, so a part is never given as the whole.
  const closed = an.rooms.length > 0 && an.rooms.every((g) => g.polygon);
  const total =
    closed && !unscaled
      ? PLAN_APP.roomsTotal(
          areaText(
            an.rooms.reduce((sum, g) => sum + g.net_area_mm2, 0),
            planUnits(plan),
          ),
          unmeasured,
        )
      : null;
  const label = [
    `Plan of ${plan.name}, ${rows.length} ${rows.length === 1 ? 'room' : 'rooms'}.`,
    overall ? PLAN_APP.overall(overall[0]!, overall[1]!) : null,
    `${PLAN_APP.roomList} has every room in words.`,
  ]
    .filter(Boolean)
    .join(' ');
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
            <Animated.View testID="plan-2d-stage" style={{ transform: moving.transform }}>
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
                      fill={
                        g.room.id === selectedRoomId || marks?.ids.has(g.room.id)
                          ? ROOM_FILL_SELECTED
                          : ROOM_FILL
                      }
                      stroke={
                        marks?.ids.has(g.room.id)
                          ? MARKED
                          : edit && g.room.id === selectedRoomId
                            ? SELECTED
                            : undefined
                      }
                      strokeWidth={
                        marks?.ids.has(g.room.id) || (edit && g.room.id === selectedRoomId)
                          ? mmPerPx * 3
                          : undefined
                      }
                      onPress={() => onSelectRoom(g.room.id === selectedRoomId ? null : g.room.id)}
                      testID={`plan-room-${g.room.id}`}
                    />
                  ) : null,
                )}
                {[...an.walls.values()].map((g) => (
                  <Line
                    key={g.wall.id}
                    x1={g.a.x}
                    y1={g.a.y}
                    x2={g.b.x}
                    y2={g.b.y}
                    stroke={
                      marks?.ids.has(g.wall.id)
                        ? MARKED
                        : edit?.selectedWallId === g.wall.id
                          ? SELECTED
                          : WALL
                    }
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
                {/* After the walls: a tap on a piece is the piece, even inside a wall's wide touch line. */}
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
                          {...(furniture.onSelect
                            ? { onPress: () => furniture.onSelect?.(on ? null : f.id) }
                            : { pointerEvents: 'none' as const })}
                          testID={`plan-piece-${f.id}`}
                        />
                      );
                    })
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
                  const swing = swingOf(o);
                  if (!swing) return <G key={o.opening.id}>{gap}</G>;
                  const { hinge, free, leaf } = swing;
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
                  const sizes = sizeLines(row?.size ?? null, row?.estimated ?? false);
                  // A label is drawn only where it fits; the room list always has it.
                  const marks = underMarks.get(g.room.id);
                  const fit = (b: LabelBox | undefined, sizes: readonly (readonly string[])[]) => {
                    const words = b && roomLabel(g.room.name, sizes, b.w, b.h, font);
                    if (!words) return null;
                    // A room with a slanting wall, or very many pins, has only its outer box: a pin may be
                    // in it.
                    const { w, h } = labelExtent(words, font);
                    const hidden = marks?.pins.some(
                      (q) =>
                        Math.min(...q.map((p) => p.x)) < b.cx + w / 2 &&
                        Math.max(...q.map((p) => p.x)) > b.cx - w / 2 &&
                        Math.min(...q.map((p) => p.y)) < b.cy + h / 2 &&
                        Math.max(...q.map((p) => p.y)) > b.cy - h / 2,
                    );
                    return hidden ? null : { at: b, words };
                  };
                  // With no open floor for it, the name alone goes over what is there, except under its
                  // own handles (the editor names the chosen room below the drawing) and a comment pin.
                  const clear = marks?.clear ?? openFloor.get(g.room.id);
                  const open = clear?.map((b) => fit(b, sizes));
                  const placed =
                    open?.find((o) => o?.words.size.length) ??
                    open?.find(Boolean) ??
                    (handles.some((h) => h.kind === 'room' && h.roomId === g.room.id)
                      ? null
                      : fit(boxes.get(g.room.id), clear ? [] : sizes));
                  if (!placed) return null;
                  const { at, words } = placed;
                  const line = font * LINE_EM;
                  // The first baseline, so the whole label sits in the middle of the room.
                  const top =
                    at.cy - ((words.name.length + words.size.length - 1) * line) / 2 + font * 0.35;
                  return (
                    // A tap on the name is a tap on the room.
                    <G key={`${g.room.id}-label`} pointerEvents="none">
                      {words.name.map((text, i) => (
                        <SvgText
                          key={text}
                          x={at.cx}
                          y={top + i * line}
                          fontFamily={FONT.text}
                          fontSize={font}
                          fill={color.textPrimary}
                          textAnchor="middle"
                        >
                          {text}
                        </SvgText>
                      ))}
                      {words.size.map((text, i) => (
                        <SvgText
                          key={`size-${i}`}
                          x={at.cx}
                          y={top + (words.name.length + i) * line}
                          fontFamily={FONT.text}
                          fontSize={font * SIZE_EM}
                          fill={color.textSecondary}
                          textAnchor="middle"
                        >
                          {text}
                        </SvgText>
                      ))}
                    </G>
                  );
                })}
                {marks?.points.map((p, i) => (
                  <Circle
                    key={`mark-${i}`}
                    cx={p.x}
                    cy={p.y}
                    r={MARK_PT * mmPerPx}
                    stroke={MARKED}
                    strokeWidth={mmPerPx * 3}
                    fill="none"
                    pointerEvents="none"
                    testID="plan-mark"
                  />
                ))}
                {outer && overall ? (
                  <Overall
                    outer={outer}
                    box={box}
                    text={overall}
                    mm={mmPerPx}
                    font={font}
                    marks={[...handles, ...(pinList ?? [])].map((m) => m.at)}
                    half={size.target / 2 / (k * view.s)}
                  />
                ) : null}
              </Svg>
            </Animated.View>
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
          {geo && pins
            ? pins.pins.map((pin) => {
                const p = toScreen(pin.at);
                const on =
                  pin.id === pins.selectedId || (pins.selectedIds?.includes(pin.id) ?? false);
                return (
                  <Pressable
                    key={`pin-${pin.id}`}
                    onPress={() => pins.onSelect(pin.id)}
                    style={[
                      styles.pin,
                      pin.resolved ? styles.pinResolved : null,
                      on ? styles.pinSelected : null,
                      { left: p.x - size.target / 2, top: p.y - size.target / 2 },
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={pin.accessibilityLabel}
                    accessibilityState={{ selected: on }}
                    testID={`plan-pin-${pin.id}`}
                  >
                    <Text
                      variant="label"
                      style={pin.resolved ? styles.pinTextResolved : styles.pinText}
                    >
                      {pin.resolved ? '\u2713' : pin.label}
                    </Text>
                  </Pressable>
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
      <View style={styles.under}>
        <Button
          label={PLAN_APP.fit}
          variant="secondary"
          size="md"
          fullWidth={false}
          onPress={() => setView(FIT)}
          accessibilityLabel="Fit the whole plan on screen"
        />
        {north ? (
          <View
            style={styles.north}
            accessible
            accessibilityLabel={northBearingWords(north.bearing_deg)}
            testID="plan-north"
          >
            <Svg width={size.iconMd} height={size.iconMd} viewBox="0 0 24 24">
              <G transform={`rotate(${north.bearing_deg} 12 12)`}>
                <Path
                  d="M12 21V4M6 10l6-6 6 6"
                  stroke={color.textPrimary}
                  strokeWidth={1.5}
                  fill="none"
                />
              </G>
            </Svg>
            <Text variant="label">{PLAN_APP.north}</Text>
          </View>
        ) : null}
        {total ? (
          <Text variant="small" tone="secondary" testID="plan-area">
            {total}
          </Text>
        ) : null}
        {scaleGate && !unscaled ? (
          <Text variant="caption" tone="tertiary" testID="plan-size-basis">
            {PLAN_APP.sizeBasis}
          </Text>
        ) : null}
        {caption ? (
          <Text variant="caption" tone="tertiary" testID="plan-caption">
            {caption}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/**
 * The overall width along the top and depth along the left, over the outer faces of the walls. Each
 * figure sits in the middle of its line, or beside a drag handle or comment pin that would cover it.
 */
function Overall({
  outer,
  box,
  text,
  mm,
  font,
  marks,
  half,
}: {
  outer: { minX: number; minY: number; maxX: number; maxY: number };
  box: { minX: number; minY: number; w: number; h: number };
  text: readonly string[];
  /** Centres of the round marks drawn over the plan, and half their size, in plan millimetres. */
  marks: readonly Point[];
  half: number;
  /** Plan millimetres in one screen point. */
  mm: number;
  font: number;
}) {
  const x = outer.minX - 8 * mm;
  const y = outer.minY - 8 * mm;
  const tick = 4 * mm;
  const line = { stroke: color.textSecondary, strokeWidth: mm };
  const words = {
    fontFamily: FONT.text,
    fontSize: font,
    fill: color.textPrimary,
    textAnchor: 'middle',
  } as const;
  const room = font / 4;
  // A mark covers a figure only when it reaches out past the dimension line, to where the words are.
  const along = (
    a: 'x' | 'y',
    across: 'x' | 'y',
    line: number,
    words: string,
    ends: [number, number],
  ) =>
    clearMiddle(
      (outer[a === 'x' ? 'minX' : 'minY'] + outer[a === 'x' ? 'maxX' : 'maxY']) / 2,
      words.length * SIZE_LETTER_EM * font,
      ends,
      marks
        .filter((m) => m[across] - half < line && m[across] + half > line - font)
        .map((m) => [m[a] - half - room, m[a] + half + room]),
    );
  const at = {
    x: along('x', 'y', y - 6 * mm, text[0]!, [box.minX, box.minX + box.w]),
    y: along('y', 'x', x - 6 * mm, text[1]!, [box.minY, box.minY + box.h]),
  };
  return (
    <G pointerEvents="none">
      <Path
        d={`M${outer.minX} ${y}H${outer.maxX}M${outer.minX} ${y - tick}v${2 * tick}M${outer.maxX} ${y - tick}v${2 * tick}`}
        fill="none"
        {...line}
      />
      <Path
        d={`M${x} ${outer.minY}V${outer.maxY}M${x - tick} ${outer.minY}h${2 * tick}M${x - tick} ${outer.maxY}h${2 * tick}`}
        fill="none"
        {...line}
      />
      <SvgText x={at.x} y={y - 6 * mm} {...words}>
        {text[0]}
      </SvgText>
      <G transform={`rotate(-90 ${x - 6 * mm} ${at.y})`}>
        <SvgText x={x - 6 * mm} y={at.y} {...words}>
          {text[1]}
        </SvgText>
      </G>
    </G>
  );
}

const styles = StyleSheet.create({
  frame: { gap: space[8], alignItems: 'flex-start' },
  north: { flexDirection: 'row', alignItems: 'center', gap: space[4] },
  under: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[12] },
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
  pin: {
    position: 'absolute',
    width: size.target,
    height: size.target,
    borderRadius: radius.round,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.actionPrimary,
    borderWidth: size.indicator,
    borderColor: color.surfaceCard,
  },
  pinResolved: { backgroundColor: color.surfaceInverse },
  pinSelected: { borderColor: color.focusRing },
  pinText: { color: color.textOnAction },
  pinTextResolved: { color: color.textOnInverse },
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
