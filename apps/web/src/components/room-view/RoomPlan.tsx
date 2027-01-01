import type { PlanScene } from '@tatva/contracts';
import { alongRun, analysePlan, placeModules, runAxis, type PlanAnalysis } from '@tatva/design';
import { bedroom } from '@tatva/core';
import type { ReactNode } from 'react';
import { frontFor, frontOf, swatchOf, wardrobesOf } from './scene';
import styles from './room-view.module.css';

type P = { x: number; y: number };
export const pts = (ps: readonly P[]) => ps.map((p) => `${p.x},${p.y}`).join(' ');

const depthOf = (placed: ReturnType<typeof placeModules>) =>
  Math.max(0, ...placed.map((m) => m.depth_mm));

/** The name of a piece inside its outline: along the longer side when it is too long, never upside down. */
function PieceLabel({ piece: f, most }: { piece: PlanScene['furniture'][number]; most: number }) {
  const { width_mm: w, depth_mm: d } = f.size;
  const need = f.item.label.length * 0.55;
  const along = need * most > w * 0.92 && d > w;
  const size = Math.min(most, ((along ? d : w) * 0.92) / need);
  const seen = (((f.rotation_deg + (along ? 90 : 0)) % 360) + 360) % 360;
  const turn = (along ? 90 : 0) + (seen > 90 && seen <= 270 ? 180 : 0);
  return (
    <text
      y={size / 3}
      fontSize={size}
      className={styles.pieceText}
      transform={turn ? `rotate(${turn})` : undefined}
    >
      {f.item.label}
    </text>
  );
}

/**
 * The room from above, to scale, drawn from the plan's own geometry: walls, door with its swing,
 * window, furniture, the wardrobe as it is asked for now, and a dashed line where it stood.
 */
export function RoomPlan({
  before,
  after,
  selected,
  label = 'The room from above, to scale, with the wardrobe before and after the change',
  small = false,
  children,
  plain = false,
  units = 'mm',
}: {
  before: PlanScene;
  after: PlanScene;
  selected: string;
  label?: string;
  /** On a card: larger words, and only the pieces that matter. */
  small?: boolean;
  /** More to draw, under the wardrobes. */
  children?: (an: PlanAnalysis) => ReactNode;
  /** The room as it will stand: no room to open doors and no earlier place. */
  plain?: boolean;
  /** A homeowner reads feet, and the wardrobe by its name; a professional reads millimetres. */
  units?: 'mm' | 'ft';
}) {
  const sized = (mm: number) =>
    units === 'ft' ? bedroom.feet(mm) : `${mm.toLocaleString('en-IN')} mm`;
  const level = after.levels[0]!.id;
  const an = analysePlan(after, level);
  const walls = [...an.walls.values()];
  const xs = walls.flatMap((w) => [w.a.x, w.b.x]);
  const ys = walls.flatMap((w) => [w.a.y, w.b.y]);
  const pad = 320;
  const x0 = Math.min(...xs) - pad;
  const y0 = Math.min(...ys) - pad;
  const w = Math.max(...xs) - x0 + pad;
  const h = Math.max(...ys) - y0 + pad;
  return (
    <svg className={styles.plan} viewBox={`${x0} ${y0} ${w} ${h}`} role="img" aria-label={label}>
      {an.rooms.map((r) => {
        const tint = swatchOf(r.room.finishes?.floor ?? null);
        return (
          <g key={r.room.id}>
            <polygon points={pts(r.inner_polygon)} className={styles.floor} />
            {tint ? <polygon points={pts(r.inner_polygon)} fill={tint} fillOpacity={0.4} /> : null}
          </g>
        );
      })}
      {walls.map((v) => (
        <line
          key={v.wall.id}
          x1={v.a.x}
          y1={v.a.y}
          x2={v.b.x}
          y2={v.b.y}
          strokeWidth={v.wall.thickness_mm}
          strokeLinecap="square"
          className={styles.wall}
        />
      ))}
      {an.openings.map(({ opening: o, wall }) => {
        if (!wall) return null;
        const at = (t: number): P => ({
          x: wall.a.x + wall.dir.x * t,
          y: wall.a.y + wall.dir.y * t,
        });
        const a = at(o.offset_mm - o.width_mm / 2);
        const b = at(o.offset_mm + o.width_mm / 2);
        const gap = (
          <line
            x1={a.x}
            y1={a.y}
            x2={b.x}
            y2={b.y}
            strokeWidth={wall.wall.thickness_mm + 4}
            className={styles.gap}
          />
        );
        if (o.kind === 'window')
          return (
            <g key={o.id}>
              {gap}
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} strokeWidth={36} className={styles.glass} />
            </g>
          );
        const hinge = o.swing === 'right' ? b : a;
        const free = o.swing === 'right' ? a : b;
        const tip = {
          x: hinge.x - wall.dir.y * o.side * o.width_mm,
          y: hinge.y + wall.dir.x * o.side * o.width_mm,
        };
        // The arc turns the short way from the open leaf to the closed one.
        const turn =
          (tip.x - hinge.x) * (free.y - hinge.y) - (tip.y - hinge.y) * (free.x - hinge.x);
        return (
          <g key={o.id}>
            {gap}
            {o.swing === 'left' || o.swing === 'right' ? (
              <>
                <line
                  x1={hinge.x}
                  y1={hinge.y}
                  x2={tip.x}
                  y2={tip.y}
                  strokeWidth={40}
                  className={styles.leaf}
                />
                <path
                  d={`M ${tip.x} ${tip.y} A ${o.width_mm} ${o.width_mm} 0 0 ${turn > 0 ? 1 : 0} ${free.x} ${free.y}`}
                  strokeWidth={12}
                  className={styles.swing}
                />
              </>
            ) : null}
          </g>
        );
      })}
      {after.furniture.map((f) => (
        <g key={f.id} transform={`translate(${f.x_mm} ${f.y_mm}) rotate(${f.rotation_deg})`}>
          <rect
            x={-f.size.width_mm / 2}
            y={-f.size.depth_mm / 2}
            width={f.size.width_mm}
            height={f.size.depth_mm}
            rx={40}
            strokeWidth={14}
            className={styles.piece}
          />
          <PieceLabel piece={f} most={small ? 210 : 150} />
        </g>
      ))}
      {children?.(an)}
      {wardrobesOf(after).map((run) => {
        const ax = runAxis(run, an);
        if (!ax) return null;
        const placed = placeModules(run, ax);
        const length = placed.at(-1)?.end_mm ?? 0;
        const depth_mm = depthOf(placed);
        const front_mm = plain ? null : frontOf(run);
        const corners = (d0: number, d1: number, l = length) => [
          alongRun(ax, 0, d0),
          alongRun(ax, l, d0),
          alongRun(ax, l, d1),
          alongRun(ax, 0, d1),
        ];
        const old =
          small || plain || before === after
            ? undefined
            : wardrobesOf(before).find((r) => r.id === run.id);
        const oldAx = old ? runAxis(old, an) : null;
        const mid = alongRun(ax, length / 2, depth_mm / 2 - 50);
        // The width is written along the wardrobe, so it stays off the wall.
        const end = alongRun(ax, length, depth_mm / 2 - 50);
        const upright = Math.abs(end.y - mid.y) > Math.abs(end.x - mid.x);
        const words = units === 'ft' ? `Wardrobe, ${sized(run.length_mm)}` : sized(run.length_mm);
        const tall = Math.min(small ? 210 : 150, (length * 0.92) / (words.length * 0.55));
        const size = alongRun(ax, length / 2, depth_mm + (front_mm ?? 0) / 2);
        return (
          <g key={run.id}>
            {front_mm === null ? null : (
              <polygon
                points={pts(corners(depth_mm, depth_mm + front_mm))}
                strokeWidth={10}
                className={styles.clear}
              />
            )}
            <polygon
              points={pts(corners(0, depth_mm))}
              strokeWidth={run.id === selected ? 26 : 14}
              className={styles.wardrobe}
            />
            {placed.slice(1).map((m) => {
              const a = alongRun(ax, m.start_mm, 0);
              const b = alongRun(ax, m.start_mm, depth_mm);
              return (
                <line
                  key={m.module.id}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  strokeWidth={12}
                  className={styles.divide}
                />
              );
            })}
            {run.shutter === 'sliding'
              ? // Two panels on two tracks, one passing behind the other.
                [
                  [0, 0.54, 30],
                  [0.46, 1, 80],
                ].map(([from, to, out]) => {
                  const a = alongRun(ax, length * from!, depth_mm + out!);
                  const b = alongRun(ax, length * to!, depth_mm + out!);
                  return (
                    <line
                      key={out}
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      strokeWidth={30}
                      className={styles.leaf}
                      data-sliding
                    />
                  );
                })
              : null}
            {old && oldAx
              ? (() => {
                  const d = depthOf(placeModules(old, oldAx));
                  return (
                    <polygon
                      points={pts([
                        alongRun(oldAx, 0, 0),
                        alongRun(oldAx, old.length_mm, 0),
                        alongRun(oldAx, old.length_mm, d),
                        alongRun(oldAx, 0, d),
                      ])}
                      strokeWidth={22}
                      className={styles.was}
                    />
                  );
                })()
              : null}
            <text
              transform={upright ? `rotate(-90 ${mid.x} ${mid.y})` : undefined}
              x={mid.x}
              y={mid.y + tall / 3}
              fontSize={tall}
              className={styles.wardrobeText}
            >
              {words}
            </text>
            {small || front_mm === null ? null : (
              <text
                transform={upright ? `rotate(-90 ${size.x} ${size.y})` : undefined}
                x={size.x}
                y={size.y + 40}
                fontSize={120}
                className={styles.clearText}
              >
                {`${sized(front_mm)} ${frontFor(run)}`}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/** A finish as a small square of its colour. The name always stands beside it. */
export function Swatch({ finish }: { finish: string | null }) {
  const hex = swatchOf(finish);
  if (!hex) return null;
  return (
    <svg className={styles.swatch} viewBox="0 0 10 10" aria-hidden="true">
      <rect width="10" height="10" fill={hex} />
    </svg>
  );
}
