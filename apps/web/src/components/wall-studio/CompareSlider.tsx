'use client';

import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { RESULT } from './copy';
import styles from './wall.module.css';

/**
 * Before and after: the design over the photo, cut at a divider the person drags. The control is a
 * real range input, so the arrow keys move it and a screen reader announces the position. The cut
 * is a clip-path on a style attribute (allowed by the CSP's `style-src-attr`).
 * AHS-P06.4: a caller may hold the position (`value` with `onValue`, so its own buttons can move it)
 * and set `keyStep`, which makes the arrow keys move by that many percent and Home and End go to
 * the ends. Without them it behaves exactly as before. Nothing animates.
 */
export function CompareSlider({
  before,
  after,
  afterAlt,
  onImageError,
  labels = { before: RESULT.before, after: RESULT.after, slider: RESULT.compare },
  help = RESULT.compareHelp,
  value,
  onValue,
  keyStep,
}: {
  before: string;
  after: string;
  afterAlt: string;
  onImageError?: () => void;
  /** ARD 04A: the workspace passes its own words ("Before", "After"); Wall Studio keeps its own. */
  labels?: { before: string; after: string; slider: string; beforeAlt?: string };
  help?: string | null;
  /** AHS-P06.4: the divider position (0 to 100) when the caller holds it. */
  value?: number;
  onValue?: (pos: number) => void;
  /** AHS-P06.4: arrow keys move by this many percent; Home and End go to the ends. */
  keyStep?: number;
}) {
  const id = useId();
  const frame = useRef<HTMLDivElement>(null);
  const [own, setOwn] = useState(50);
  const [dragging, setDragging] = useState(false);
  const pos = value ?? own;
  const setPos = (next: number) => {
    const clamped = Math.round(Math.min(100, Math.max(0, next)));
    if (onValue) onValue(clamped);
    else setOwn(clamped);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!keyStep) return;
    const next =
      e.key === 'ArrowLeft' || e.key === 'ArrowDown'
        ? pos - keyStep
        : e.key === 'ArrowRight' || e.key === 'ArrowUp'
          ? pos + keyStep
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? 100
              : null;
    if (next === null) return;
    e.preventDefault();
    setPos(next);
  };

  const fromPointer = (e: PointerEvent<HTMLDivElement>) => {
    const box = frame.current?.getBoundingClientRect();
    if (!box || box.width === 0) return;
    setPos(((e.clientX - box.left) / box.width) * 100);
  };

  return (
    <div className={styles.compare}>
      <div
        ref={frame}
        className={styles.compareFrame}
        onPointerDown={(e) => {
          setDragging(true);
          e.currentTarget.setPointerCapture?.(e.pointerId);
          fromPointer(e);
        }}
        onPointerMove={(e) => dragging && fromPointer(e)}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
      >
        {/* Signed image links from the API; next/image cannot proxy them. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={before}
          alt={labels.beforeAlt ?? labels.before}
          className={styles.compareImage}
          onError={onImageError}
        />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={after}
          alt={afterAlt}
          className={`${styles.compareImage} ${styles.compareAfter}`}
          style={{ clipPath: `inset(0 0 0 ${pos}%)` }}
          onError={onImageError}
          data-compare="after"
        />
        <span className={styles.compareDivider} style={{ left: `${pos}%` }} aria-hidden="true" />
        <span className={`${styles.compareTag} ${styles.compareTagLeft}`} aria-hidden="true">
          {labels.before}
        </span>
        <span className={`${styles.compareTag} ${styles.compareTagRight}`} aria-hidden="true">
          {labels.after}
        </span>
      </div>
      <label htmlFor={id} className="visually-hidden">
        {labels.slider}
      </label>
      <input
        id={id}
        type="range"
        min={0}
        max={100}
        step={keyStep ?? 1}
        value={pos}
        aria-valuetext={`${labels.before} ${pos}%, ${labels.after} ${100 - pos}%`}
        className={styles.range}
        onChange={(e) => setPos(Number(e.target.value))}
        onKeyDown={onKeyDown}
      />
      {help ? <p className={styles.meta}>{help}</p> : null}
    </div>
  );
}
