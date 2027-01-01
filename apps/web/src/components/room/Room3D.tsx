'use client';

import type { PlanScene } from '@tatva/contracts';
import { SceneView } from '../room-view/scene3d';
import { Button } from '@tatva/ui-web/ui/Button';
import dynamic from 'next/dynamic';
import { use, useEffect, useRef, useState } from 'react';
import type { RoomDrawing } from '../room-view/types';
import { serverDraw, type Draw } from './room-engine';
import styles from './room.module.css';
import { RoomWalk } from './walk-switch';

/** Fetched only when somebody walks in. */
const Walk = dynamic(() => import('../room-view/walk/Walk'), { ssr: false });

const DRAW = serverDraw();

/** The measured room in 3D. */
export default function Room3D({
  plan,
  finish,
  label,
  draw = DRAW,
}: {
  plan: PlanScene;
  finish: string;
  label: string;
  draw?: Draw;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<SceneView | null>(null);
  const [state, setState] = useState<'drawing' | 'ready' | 'part' | 'failed' | 'away'>('drawing');
  const [inside, setInside] = useState(false);
  const walk = use(RoomWalk);
  const [drawn, setDrawn] = useState<RoomDrawing | null>(null);
  const [walking, setWalking] = useState(false);
  /** This device could not show the walk, so "Stand inside" is the plain view again. */
  const [plain, setPlain] = useState(false);
  const look = (to: boolean) => {
    view.current?.look(to);
    setInside(to);
  };

  useEffect(() => {
    let v: SceneView | null = null;
    try {
      v = new SceneView(canvas.current!, () => undefined);
    } catch {
      // No 3D graphics on this device. The room is shown first in the next effect.
    }
    view.current = v;
    return () => {
      view.current = null;
      v?.close();
    };
  }, []);

  useEffect(() => {
    let left = false;
    const v = view.current;
    void (v ? draw(plan, finish) : Promise.resolve(null)).then(
      (drawing) => {
        if (left) return;
        if (!v || !drawing) return setState('failed');
        v.put(drawing);
        setDrawn(drawing);
        setState(v.missing().length ? 'part' : 'ready');
      },
      () => {
        if (!left) setState('away');
      },
    );
    return () => {
      left = true;
    };
  }, [plan, finish, draw]);

  return (
    <div className={styles.solid} data-state={state}>
      <canvas ref={canvas} role="img" aria-label={label} />
      {state === 'ready' || state === 'part' ? (
        <div className={styles.stand}>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => (walk && !plain && !inside ? setWalking(true) : look(!inside))}
          >
            {inside ? 'See it from above' : 'Stand inside'}
          </Button>
        </div>
      ) : null}
      {walking && drawn ? (
        <Walk
          drawing={drawn}
          label={label}
          onClose={() => setWalking(false)}
          onFail={() => {
            setWalking(false);
            setPlain(true);
            look(true);
          }}
        />
      ) : null}
      {state === 'ready' ? null : (
        <p role="status">
          {
            {
              drawing: 'Drawing your room in 3D',
              part: 'Something in this plan is not drawn in 3D. The plan shows everything.',
              away: 'The 3D view could not be drawn just now. The plan has the same sizes.',
              failed: 'The 3D view does not work on this device. The plan has the same sizes.',
            }[state]
          }
        </p>
      )}
    </div>
  );
}
