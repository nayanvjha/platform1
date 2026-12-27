'use client';

import { Button } from '@tatva/ui-web/ui/Button';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { RoomDrawing } from '../types';
import styles from './walk.module.css';
import { WalkView } from './view';

/**
 * Walking through the planned room, over the whole screen. The light is worked out on this device
 * and gets better while one looks. `onFail` is called when the device cannot show it, so that the
 * page can show the room as it did before.
 */
export default function Walk({
  drawing,
  label,
  onClose,
  onFail,
}: {
  drawing: RoomDrawing;
  label: string;
  onClose: () => void;
  onFail: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<WalkView | null>(null);
  const knob = useRef<HTMLSpanElement>(null);
  const [share, setShare] = useState(0);
  const [places, setPlaces] = useState<WalkView['room']['places']>([]);
  const [evening, setEvening] = useState(false);
  const [touring, setTouring] = useState(false);
  const [about, setAbout] = useState(false);
  const failed = useRef(onFail);
  useEffect(() => {
    failed.current = onFail;
  });

  useEffect(() => {
    const d = dialog.current!;
    const from = document.activeElement as HTMLElement | null;
    d.showModal();
    let gone = false;
    let v: WalkView | null = null;
    // After the first paint, so that the waiting line is seen before the work starts.
    const wait = setTimeout(() => {
      try {
        v = new WalkView(canvas.current!, drawing, { light: setShare, tour: setTouring });
        if (!v.room.places.length) throw new Error('There is nowhere to stand in this room');
        view.current = v;
        setPlaces(v.room.places);
        v.done.catch(() => {
          if (!gone) failed.current();
        });
      } catch {
        failed.current();
      }
    }, 60);
    return () => {
      gone = true;
      clearTimeout(wait);
      view.current = null;
      v?.close();
      d.close();
      from?.focus();
    };
  }, [drawing]);

  const thumb = (e: PointerEvent<HTMLDivElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    const down = e.type !== 'pointerup' && e.type !== 'pointercancel';
    if (e.type === 'pointerdown') {
      e.currentTarget.setPointerCapture(e.pointerId);
      view.current?.walker.stop();
    } else if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    let [x, y] = [0, 0];
    if (down) {
      [x, y] = [(e.clientX - b.left - b.width / 2) / 40, (e.clientY - b.top - b.height / 2) / 40];
      const l = Math.max(1, Math.hypot(x, y));
      [x, y] = [x / l, y / l];
    }
    view.current?.push(x, -y);
    knob.current!.style.transform = `translate(${x * 28}px, ${y * 28}px)`;
  };
  const light = (on: boolean) => {
    setEvening(on);
    view.current?.setEvening(on);
  };

  return (
    <dialog
      ref={dialog}
      className={styles.walk}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <canvas
        ref={canvas}
        role="img"
        tabIndex={0}
        aria-label={`${label}. Arrow keys walk. The buttons take you to each place.`}
      />
      {share === 0 ? (
        <p className={styles.wait} role="status">
          Working out the light in your room
        </p>
      ) : null}
      <div className={styles.top}>
        <div className={styles.back}>
          <Button variant="secondary" size="sm" onClick={onClose}>
            Back to your plan
          </Button>
        </div>
        {share > 0 ? (
          <div className={styles.pair} role="group" aria-label="Light">
            <button type="button" aria-pressed={!evening} onClick={() => light(false)}>
              Day
            </button>
            <button type="button" aria-pressed={evening} onClick={() => light(true)}>
              Evening
            </button>
          </div>
        ) : null}
      </div>
      {share > 0 ? (
        <>
          <div className={styles.foot}>
            <div
              className={styles.pad}
              aria-hidden="true"
              onPointerDown={thumb}
              onPointerMove={thumb}
              onPointerUp={thumb}
              onPointerCancel={thumb}
            >
              <span ref={knob} />
            </div>
            <div className={styles.places} role="group" aria-label="Go to">
              <button
                type="button"
                aria-pressed={touring}
                onClick={() =>
                  touring ? view.current?.walker.stop() : view.current?.walker.startTour()
                }
              >
                {touring ? 'Stop' : 'Walk me through'}
              </button>
              {places.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => view.current?.walker.go(p.at, p.to)}
                >
                  {p.name}
                </button>
              ))}
            </div>
            <p className={styles.how}>
              <span className={styles.mouse}>
                Drag to look round. Arrow keys walk, or click the floor.
              </span>
              <span className={styles.touch}>
                Drag to look round. Tap the floor or use the round pad to walk.
              </span>{' '}
              <button type="button" aria-expanded={about} onClick={() => setAbout(!about)}>
                What is only for the look?
              </button>
            </p>
            {about ? (
              <p className={styles.about}>
                Your walls, door, window, furniture and finish are the ones in your plan. The
                bedding, chair, curtains, rug, lamps, pictures, books, plant, floor and the view
                outside are only there for the look. They are not in your plan or its price. The
                sunlight is an example.
              </p>
            ) : null}
          </div>
        </>
      ) : null}
    </dialog>
  );
}
