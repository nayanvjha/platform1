import type { PlanScene } from '@tatva/contracts';
import { alongRun, analysePlan, moduleSize, placeModules, pointAt, runAxis } from '@tatva/design';
import { bedroom } from '@tatva/core';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { G, Line, Path, Polygon, Rect, Text as SvgText } from 'react-native-svg';
import { swingOf } from '@/components/plans/PlanView2D';
import { color, FONT, radius } from '@/theme';

const pts = (ps: readonly { x: number; y: number }[]) => ps.map((p) => `${p.x},${p.y}`).join(' ');
const PAD_MM = 200;

/** The bedroom from above, to scale, from the plan itself: walls, door, window, pieces, wardrobe. */
export function RoomPlan({
  scene,
  label,
  small = false,
}: {
  scene: PlanScene;
  label: string;
  /** Beside another plan: larger words, and only the ones that matter. */
  small?: boolean;
}) {
  const drawn = useMemo(() => {
    const an = analysePlan(scene, scene.levels[0]!.id);
    const walls = [...an.walls.values()];
    const xs = walls.flatMap((w) => [w.a.x, w.b.x]);
    const ys = walls.flatMap((w) => [w.a.y, w.b.y]);
    const [x, y] = [Math.min(...xs) - PAD_MM, Math.min(...ys) - PAD_MM];
    const box = { x, y, w: Math.max(...xs) - x + PAD_MM, h: Math.max(...ys) - y + PAD_MM };
    const wardrobes = (scene.cabinet_runs ?? [])
      .filter((r) => r.family === 'wardrobe')
      .flatMap((run) => {
        const ax = runAxis(run, an);
        if (!ax) return [];
        const placed = placeModules(run, ax);
        const length = placed.at(-1)?.end_mm ?? 0;
        const depth = moduleSize('wardrobe', run.tier, run).depth_mm;
        const mid = alongRun(ax, length / 2, depth / 2);
        const end = alongRun(ax, length, depth / 2);
        return [
          {
            run,
            corners: [
              alongRun(ax, 0, 0),
              alongRun(ax, length, 0),
              alongRun(ax, length, depth),
              alongRun(ax, 0, depth),
            ],
            divides: placed
              .slice(1)
              .map((m) => [alongRun(ax, m.start_mm, 0), alongRun(ax, m.start_mm, depth)] as const),
            sliding:
              run.shutter === 'sliding'
                ? // Two panels on two tracks, one passing behind the other.
                  [
                    [alongRun(ax, 0, depth + 30), alongRun(ax, length * 0.54, depth + 30)] as const,
                    [
                      alongRun(ax, length * 0.46, depth + 80),
                      alongRun(ax, length, depth + 80),
                    ] as const,
                  ]
                : [],
            label: `Wardrobe, ${bedroom.feet(run.length_mm)}`,
            length,
            mid,
            upright: Math.abs(end.y - mid.y) > Math.abs(end.x - mid.x),
          },
        ];
      });
    return { an, walls, box, wardrobes };
  }, [scene]);
  const { an, walls, box, wardrobes } = drawn;
  const words = small ? 230 : 160;
  return (
    <View
      style={[styles.box, { aspectRatio: box.w / box.h }]}
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
    >
      <Svg width="100%" height="100%" viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}>
        {an.rooms.map((r) => (
          <Polygon key={r.room.id} points={pts(r.inner_polygon)} fill={color.bgPage} />
        ))}
        {walls.map((w) => (
          <Line
            key={w.wall.id}
            x1={w.a.x}
            y1={w.a.y}
            x2={w.b.x}
            y2={w.b.y}
            stroke={color.textPrimary}
            strokeWidth={w.wall.thickness_mm}
            strokeLinecap="square"
          />
        ))}
        {an.openings.map((o) => {
          if (!o.wall) return null;
          const a = pointAt(o.wall, o.opening.offset_mm - o.opening.width_mm / 2);
          const b = pointAt(o.wall, o.opening.offset_mm + o.opening.width_mm / 2);
          const across = { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
          const swing = swingOf(o);
          const turn = swing
            ? (swing.leaf.x - swing.hinge.x) * (swing.free.y - swing.hinge.y) -
              (swing.leaf.y - swing.hinge.y) * (swing.free.x - swing.hinge.x)
            : 0;
          const reach = o.opening.width_mm;
          return (
            <G key={o.opening.id}>
              <Line {...across} stroke={color.bgPage} strokeWidth={o.wall.wall.thickness_mm + 4} />
              {o.opening.kind === 'window' ? (
                <Line {...across} stroke={color.infoText} strokeWidth={40} />
              ) : null}
              {swing ? (
                <>
                  <Line
                    x1={swing.hinge.x}
                    y1={swing.hinge.y}
                    x2={swing.leaf.x}
                    y2={swing.leaf.y}
                    stroke={color.textPrimary}
                    strokeWidth={40}
                  />
                  <Path
                    d={`M ${swing.leaf.x} ${swing.leaf.y} A ${reach} ${reach} 0 0 ${turn > 0 ? 1 : 0} ${swing.free.x} ${swing.free.y}`}
                    stroke={color.textSecondary}
                    strokeWidth={14}
                    strokeDasharray="70 50"
                    fill="none"
                  />
                </>
              ) : null}
            </G>
          );
        })}
        {scene.furniture.map((f) => (
          <G key={f.id} transform={`translate(${f.x_mm} ${f.y_mm}) rotate(${f.rotation_deg})`}>
            <Rect
              x={-f.size.width_mm / 2}
              y={-f.size.depth_mm / 2}
              width={f.size.width_mm}
              height={f.size.depth_mm}
              rx={40}
              fill={color.bgSubtle}
              stroke={color.textPrimary}
              strokeWidth={14}
            />
          </G>
        ))}
        {/* Never upside down: a turned piece's name stays level, or runs up the page. */}
        {scene.furniture.map((f) => {
          const side = f.rotation_deg % 180 !== 0;
          const [w, h] = side
            ? [f.size.depth_mm, f.size.width_mm]
            : [f.size.width_mm, f.size.depth_mm];
          const wide = f.item.label.length * words * 0.56;
          if (wide > Math.max(w, h)) return null;
          return (
            <SvgText
              key={f.id}
              x={f.x_mm}
              y={f.y_mm + words / 3}
              fontSize={words}
              fontFamily={FONT.text}
              fill={color.textSecondary}
              textAnchor="middle"
              transform={wide > w ? `rotate(-90 ${f.x_mm} ${f.y_mm})` : undefined}
            >
              {f.item.label}
            </SvgText>
          );
        })}
        {wardrobes.map(({ run, corners, divides, sliding, label: name, length, mid, upright }) => (
          <G key={run.id}>
            <Polygon
              points={pts(corners)}
              fill={color.surfaceSelected}
              stroke={color.actionPrimary}
              strokeWidth={26}
            />
            {divides.map(([a, b]) => (
              <Line
                key={`${a.x},${a.y}`}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke={color.borderStrong}
                strokeWidth={12}
              />
            ))}
            {sliding.map(([a, b]) => (
              <Line
                key={`${a.x},${a.y}`}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke={color.textPrimary}
                strokeWidth={30}
              />
            ))}
            <SvgText
              x={mid.x}
              y={mid.y + Math.min(words, (length * 0.92) / (name.length * 0.56)) / 3}
              fontSize={Math.min(words, (length * 0.92) / (name.length * 0.56))}
              fontFamily={FONT.textMedium}
              fill={color.textPrimary}
              textAnchor="middle"
              transform={upright ? `rotate(-90 ${mid.x} ${mid.y})` : undefined}
            >
              {name}
            </SvgText>
          </G>
        ))}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    width: '100%',
    overflow: 'hidden',
    borderRadius: radius.tile,
    backgroundColor: color.bgSubtle,
  },
});
