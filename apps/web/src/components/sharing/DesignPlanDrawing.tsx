import type { DesignScene, DesignSceneAny } from '@tatva/contracts';
import { columnRect, columnsOf, pieceLabel, pieceReach, roomOutline } from '@tatva/design';
import styles from './design-share.module.css';

/**
 * G-03: a shared room design seen from above, drawn from the scene itself (plan coordinates in mm,
 * y grows south). The room outline, doors and windows on their walls, and each object's footprint
 * rotated about its centre. A drawing of the saved scene, not a measured drawing.
 */
export function DesignPlanDrawing({ scene }: { scene: DesignSceneAny }) {
  const w = scene.room.width.value_mm;
  const d = scene.room.depth.value_mm;
  const pad = Math.max(w, d) * 0.04;
  // Plan text is in millimetres, so it is sized from the room: about 11 px on a phone.
  const text = Math.max(w, d) * 0.024;
  const opening = (o: DesignScene['room']['openings'][number]) => {
    const len = o.width.value_mm;
    const at = o.offset_mm;
    const [x1, y1, x2, y2] =
      o.wall === 'north'
        ? [at, 0, at + len, 0]
        : o.wall === 'south'
          ? [at, d, at + len, d]
          : o.wall === 'west'
            ? [0, at, 0, at + len]
            : [w, at, w, at + len];
    return (
      <line
        key={o.id}
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        className={o.kind === 'door' ? styles.door : styles.window}
        vectorEffect="non-scaling-stroke"
      />
    );
  };
  return (
    <svg
      className={styles.drawing}
      viewBox={`${-pad} ${-pad} ${w + pad * 2} ${d + pad * 2}`}
      role="img"
      aria-label={`Top view of ${scene.room.name}, ${(w / 1000).toFixed(1)} by ${(d / 1000).toFixed(1)} metres`}
      data-testid="design-plan"
    >
      <polygon
        points={roomOutline(scene)
          .map((p) => `${p.x},${p.y}`)
          .join(' ')}
        className={styles.room}
        vectorEffect="non-scaling-stroke"
      />
      {scene.objects.map((o) => (
        <g key={o.id} transform={`translate(${o.x_mm} ${o.y_mm}) rotate(${o.rotation_deg})`}>
          <rect
            x={-o.width_mm / 2}
            y={-o.depth_mm / 2}
            width={o.width_mm}
            height={o.depth_mm}
            className={o.floor_layer ? styles.rug : styles.object}
            vectorEffect="non-scaling-stroke"
          />
        </g>
      ))}
      {scene.objects
        .filter((o) => !o.floor_layer)
        .map((o) => {
          const reach = pieceReach(o);
          const lines = pieceLabel(o.category, reach.across, reach.down, {
            letter: text * 0.56,
            line: text * 1.2,
          });
          return lines.map((line, i) => (
            <text
              key={`${o.id}-${line}`}
              x={o.x_mm}
              y={o.y_mm + text * 0.35 + (i - (lines.length - 1) / 2) * text * 1.2}
              fontSize={text}
              className={styles.name}
            >
              {line}
            </text>
          ));
        })}
      {columnsOf(scene).map((c) => {
        const r = columnRect(c);
        return (
          <rect
            key={c.id}
            x={r.minX}
            y={r.minY}
            width={r.maxX - r.minX}
            height={r.maxY - r.minY}
            className={styles.object}
            vectorEffect="non-scaling-stroke"
          />
        );
      })}
      {scene.room.openings.map(opening)}
    </svg>
  );
}
