import type { SiteVisitWall } from '@tatva/contracts';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';
import { color, radius, space } from '@/theme';

const PAD_MM = 500;
const HEIGHT = 180;

/**
 * PS-03 section 6: the floor's walls as thin lines, with the wall to measure now thick and ended by
 * two dots, so it is found by its weight and not by colour. Drawn only when the server says where
 * the walls stand.
 */
export function SiteWallSketch({
  walls,
  wall,
}: {
  walls: readonly SiteVisitWall[];
  wall: SiteVisitWall;
}) {
  if (!wall.line) return null;
  const floor = walls.filter((w) => w.level_id === wall.level_id && w.line);
  const xs = floor.flatMap((w) => [w.line!.ax_mm, w.line!.bx_mm]);
  const ys = floor.flatMap((w) => [w.line!.ay_mm, w.line!.by_mm]);
  const x = Math.min(...xs) - PAD_MM;
  const y = Math.min(...ys) - PAD_MM;
  const w = Math.max(...xs) + PAD_MM - x;
  const h = Math.max(...ys) + PAD_MM - y;
  // One point on the phone, in plan millimetres (the sketch is as tall as the box, or as wide).
  const pt = Math.max(h / HEIGHT, w / (HEIGHT * 1.6));
  const line = wall.line;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Sketch of ${wall.level_name || 'this floor'}. The wall to measure${
        wall.rooms.length ? `, at ${wall.rooms.join(' and ')},` : ''
      } is drawn thick.`}
      style={styles.box}
      testID="site-wall-sketch"
    >
      <Svg width="100%" height={HEIGHT} viewBox={`${x} ${y} ${w} ${h}`}>
        {floor.map((o) => (
          <Line
            key={o.wall_id}
            x1={o.line!.ax_mm}
            y1={o.line!.ay_mm}
            x2={o.line!.bx_mm}
            y2={o.line!.by_mm}
            stroke={color.textTertiary}
            strokeWidth={pt}
          />
        ))}
        <Line
          x1={line.ax_mm}
          y1={line.ay_mm}
          x2={line.bx_mm}
          y2={line.by_mm}
          stroke={color.textPrimary}
          strokeWidth={5 * pt}
          testID={`site-wall-now-${wall.wall_id}`}
        />
        <Circle cx={line.ax_mm} cy={line.ay_mm} r={5 * pt} fill={color.textPrimary} />
        <Circle cx={line.bx_mm} cy={line.by_mm} r={5 * pt} fill={color.textPrimary} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { padding: space[12], borderRadius: radius.card, backgroundColor: color.bgSubtle },
});
