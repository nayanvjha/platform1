import type { PlanCabinetRun } from '@tatva/contracts';
import { moduleSize, placeModules, runParts } from '@tatva/design';
import styles from './room-view.module.css';

/** The wardrobe seen from the front, to scale. `frame` keeps two drawings at the same scale. */
export function WardrobeFront({
  run,
  frame,
  label,
}: {
  run: PlanCabinetRun;
  frame: { width: number; top: number };
  label: string;
}) {
  const { height_mm: H, bottom_mm: base } = moduleSize('wardrobe', run.tier, run);
  const parts = runParts(run);
  const placed = placeModules(run, null);
  const Y = (above: number) => frame.top - above;
  const start = (frame.width - run.length_mm) / 2;
  const dim = 190;
  return (
    <svg
      className={styles.front}
      viewBox={`-60 -60 ${frame.width + 120} ${frame.top + dim + 60}`}
      role="img"
      aria-label={label}
    >
      <line
        x1={-60}
        x2={frame.width + 60}
        y1={frame.top}
        y2={frame.top}
        strokeWidth={12}
        className={styles.ground}
      />
      {placed.map((m) => {
        // On the right side of its wall the first section stands at the viewer's right.
        const from = run.side === 'right' ? run.length_mm - m.end_mm : m.start_mm;
        const x = start + from;
        const W = m.module.width_mm;
        if (m.module.kind !== 'wardrobe')
          return (
            <rect
              key={m.module.id}
              x={x}
              y={Y(base + H)}
              width={W}
              height={H}
              strokeWidth={12}
              className={styles.filler}
            />
          );
        // The number of doors is the cut list's own.
        const doors = (name: string) =>
          parts.find((p) => p.module_id === m.module.id && p.name === name)?.quantity ?? 0;
        const sliding = run.shutter === 'sliding';
        const main = doors(sliding ? 'Sliding shutter' : 'Shutter');
        const loft = m.module.loft_mm ?? 0;
        const row = (n: number, bottom: number, height: number, kind: string) =>
          Array.from({ length: n }, (_, i) => {
            const w = W / n;
            const dx = x + i * w;
            const pull =
              sliding && kind === 'main' ? dx + 70 : i === 0 && n === 2 ? dx + w - 60 : dx + 60;
            return (
              <g key={`${kind}${i}`}>
                <rect
                  x={dx}
                  y={Y(bottom + height)}
                  width={w}
                  height={height}
                  strokeWidth={12}
                  className={kind === 'main' ? styles.door : styles.loftDoor}
                />
                {kind === 'main' ? (
                  <line
                    x1={pull}
                    x2={pull}
                    y1={Y(bottom + height / 2 + 130)}
                    y2={Y(bottom + height / 2 - 130)}
                    strokeWidth={sliding ? 44 : 22}
                    className={styles.pull}
                  />
                ) : null}
              </g>
            );
          });
        return (
          <g key={m.module.id}>
            {row(main, base, H, 'main')}
            {loft > 0 ? row(doors('Loft shutter'), base + H, loft, 'loft') : null}
            <text x={x + W / 2} y={frame.top + 150} fontSize={120} className={styles.sectionText}>
              {W.toLocaleString('en-IN')}
            </text>
          </g>
        );
      })}
      {run.shutter === 'sliding' ? (
        <line
          x1={start}
          x2={start + run.length_mm}
          y1={Y(base + H) + 14}
          y2={Y(base + H) + 14}
          strokeWidth={34}
          className={styles.track}
        />
      ) : null}
      {base > 0 ? (
        <rect x={start} y={Y(base)} width={run.length_mm} height={base} className={styles.plinth} />
      ) : null}
    </svg>
  );
}

export const topOf = (run: PlanCabinetRun) => {
  const s = moduleSize('wardrobe', run.tier, run);
  return s.bottom_mm + s.height_mm + Math.max(0, ...run.modules.map((m) => m.loft_mm ?? 0));
};
