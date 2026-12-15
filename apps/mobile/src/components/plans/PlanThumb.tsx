import type { PlanScene } from '@tatva/contracts';
import { analysePlan } from '@tatva/design';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Line, Polygon, Text as SvgText } from 'react-native-svg';
import { color, FONT, radius } from '@/theme';

const PAD_MM = 400;

/**
 * One floor of a layout as a still picture: walls, room fills and room names, with no gestures, so
 * it can sit in a scrolling list. The viewer (`PlanView2D`) draws the same analysis.
 */
export function PlanThumb({
  plan,
  levelId,
  width,
  label,
}: {
  plan: PlanScene;
  levelId: string;
  width: number;
  label: string;
}) {
  const an = useMemo(() => analysePlan(plan, levelId), [plan, levelId]);
  const walls = [...an.walls.values()];
  if (!walls.length || !width) return null;
  const xs = walls.flatMap((g) => [g.a.x, g.b.x]);
  const ys = walls.flatMap((g) => [g.a.y, g.b.y]);
  const x = Math.min(...xs) - PAD_MM;
  const y = Math.min(...ys) - PAD_MM;
  const w = Math.max(...xs) + PAD_MM - x;
  const h = Math.max(...ys) + PAD_MM - y;
  // Names are sized for the screen, then converted to plan millimetres.
  const type = (11 * w) / width;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={styles.box}
      testID={`plan-thumb-${levelId}`}
    >
      <Svg width={width} height={(width * h) / w} viewBox={`${x} ${y} ${w} ${h}`}>
        {an.rooms.map((g) =>
          g.polygon ? (
            <Polygon
              key={g.room.id}
              points={g.polygon.map((p) => `${p.x},${p.y}`).join(' ')}
              fill={color.bgSubtle}
            />
          ) : null,
        )}
        {walls.map((g) => (
          <Line
            key={g.wall.id}
            x1={g.a.x}
            y1={g.a.y}
            x2={g.b.x}
            y2={g.b.y}
            stroke={color.textPrimary}
            strokeWidth={g.wall.thickness_mm}
            strokeLinecap="square"
          />
        ))}
        {an.rooms.map((g) => {
          if (!g.polygon) return null;
          const rx = g.polygon.map((p) => p.x);
          const ry = g.polygon.map((p) => p.y);
          const rw = Math.max(...rx) - Math.min(...rx);
          // A name wider than its room is left out; the viewer's Rooms list has every one.
          if ((g.room.name.length * 0.55 + 1.5) * type > rw) return null;
          return (
            <SvgText
              key={`${g.room.id}-name`}
              x={(Math.max(...rx) + Math.min(...rx)) / 2}
              y={(Math.max(...ry) + Math.min(...ry)) / 2 + type * 0.35}
              fontFamily={FONT.text}
              fontSize={type}
              fill={color.textPrimary}
              textAnchor="middle"
            >
              {g.room.name}
            </SvgText>
          );
        })}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: color.surfaceCard, borderRadius: radius.xs, overflow: 'hidden' },
});
