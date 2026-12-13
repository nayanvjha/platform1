'use client';

import type { ReferencePlacement } from '@tatva/contracts';
import {
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import styles from './collage.module.css';
import {
  arrowMove,
  movePlacement,
  resizePlacement,
  toPercents,
  withPercent,
} from './collage-model';
import { REFERENCE_TOOLS_COPY as C, placementWords } from './reference-tools-copy';

/**
 * AHS-P06.5: collage mode on the design canvas (it fills the canvas's `editor` slot in place of the
 * mask editor). The person drags their item picture onto the photo, drags its corner to size it, or
 * uses the arrow keys and the typed percentages. Only the box is sent; the worker pastes the item
 * itself and the result is composited back inside the box, so nothing outside it can change.
 */
export function CollagePlacer({
  src,
  alt,
  itemSrc,
  itemAlt,
  value,
  onChange,
  disabled = false,
  note = null,
}: {
  src: string;
  alt: string;
  itemSrc: string;
  itemAlt: string;
  value: ReferencePlacement;
  onChange: (next: ReferencePlacement) => void;
  disabled?: boolean;
  /** On a narrow screen the edit bar sits under the picture (as with the mask editor). */
  note?: ReactNode;
}) {
  const id = useId();
  const stage = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{
    mode: 'move' | 'resize';
    x: number;
    y: number;
    start: ReferencePlacement;
  } | null>(null);
  // The typed fields keep what the person is typing until it is a number.
  const [typed, setTyped] = useState<Partial<Record<keyof ReferencePlacement, string>>>({});

  const begin = (mode: 'move' | 'resize') => (e: PointerEvent<HTMLElement>) => {
    if (disabled) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    drag.current = { mode, x: e.clientX, y: e.clientY, start: value };
  };
  const onMove = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    const rect = stage.current?.getBoundingClientRect();
    if (!d || !rect || !rect.width || !rect.height) return;
    const dx = (e.clientX - d.x) / rect.width;
    const dy = (e.clientY - d.y) / rect.height;
    onChange(d.mode === 'move' ? movePlacement(d.start, dx, dy) : resizePlacement(d.start, dx, dy));
  };
  const end = () => {
    drag.current = null;
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const step = arrowMove(e.key, e.shiftKey);
    if (!step) return;
    e.preventDefault();
    onChange(movePlacement(value, step[0], step[1]));
  };

  const pct = toPercents(value);
  const field = (k: keyof ReferencePlacement, label: string) => (
    <label className={styles.field} htmlFor={`${id}-${k}`}>
      {label}
      <input
        id={`${id}-${k}`}
        inputMode="numeric"
        value={typed[k] ?? String(pct[k])}
        disabled={disabled}
        data-collage-field={k}
        onChange={(e) => {
          const text = e.target.value;
          setTyped((t) => ({ ...t, [k]: text }));
          const next = withPercent(value, k, text);
          if (next !== value) onChange(next);
        }}
        onBlur={() => setTyped((t) => ({ ...t, [k]: undefined }))}
      />
    </label>
  );

  return (
    <div data-collage="">
      <div
        ref={stage}
        className={styles.stage}
        role="group"
        aria-label={C.stage_label}
        onPointerMove={onMove}
        onPointerUp={end}
        onPointerCancel={end}
      >
        {/* A private picture through the API (signed redirect); never next/image. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className={styles.photo} src={src} alt={alt} draggable={false} />
        <div
          className={styles.box}
          style={{
            left: `${value.x * 100}%`,
            top: `${value.y * 100}%`,
            width: `${value.w * 100}%`,
            height: `${value.h * 100}%`,
          }}
          tabIndex={disabled ? -1 : 0}
          role="group"
          aria-label={C.box_label}
          aria-roledescription="movable item"
          aria-describedby={`${id}-where`}
          aria-disabled={disabled || undefined}
          data-collage-box=""
          onPointerDown={begin('move')}
          onKeyDown={onKey}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className={styles.item} src={itemSrc} alt={itemAlt} draggable={false} />
          <span
            className={styles.handle}
            aria-hidden="true"
            data-collage-handle=""
            onPointerDown={begin('resize')}
          />
        </div>
      </div>
      <p id={`${id}-where`} className={styles.note} aria-live="polite" data-collage-where="">
        {placementWords(value)}
      </p>
      <fieldset className={styles.fields} aria-label={C.resize_label} disabled={disabled}>
        {field('x', C.left)}
        {field('y', C.top)}
        {field('w', C.width)}
        {field('h', C.height)}
      </fieldset>
      <p className={styles.note}>{C.note}</p>
      {note}
    </div>
  );
}
