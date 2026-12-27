'use client';

import { PICTURE_FIT, PICTURE_ZOOM_MAX, boundZoom, pinchZoom, zoomAt } from '@tatva/core';
import { Icon } from '@tatva/icons/web';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { RESULT } from './copy';
import styles from './wall.module.css';

/** The frame measured in itself: a zoom's `x` and `y` are then shares of its width and height. */
const WHOLE = { w: 1, h: 1 };
const ZOOM_STEP = 0.5;
/** The most one wheel event zooms by, so a mouse's notch and a trackpad's small steps both feel even. */
const WHEEL_MAX = 50;
/** How near the divider (in pixels) a press takes hold of it while the pictures are zoomed. */
const DIVIDER_REACH = 24;

/**
 * Before and after: the design over the photo, cut at a divider the person drags. The control is a
 * real range input, so the arrow keys move it and a screen reader announces the position. The cut
 * is a clip-path on a style attribute (allowed by the CSP's `style-src-attr`).
 * AHS-P06.4: a caller may hold the position (`value` with `onValue`, so its own buttons can move it)
 * and set `keyStep`, which makes the arrow keys move by that many percent and Home and End go to
 * the ends. Without them it behaves exactly as before. Nothing animates.
 * AI-08 FR-2: with `zoom` (the words of its three buttons) two fingers, Ctrl and the wheel, or the
 * buttons zoom both pictures as one. The divider stays in the frame; while zoomed, a press on it
 * moves it and a press beside it moves the pictures.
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
  zoom: zoomWords,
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
  /** AI-08: turns zoom on; the names of its buttons. */
  zoom?: { in: string; out: string; fit: string };
}) {
  const id = useId();
  const frame = useRef<HTMLDivElement>(null);
  const [own, setOwn] = useState(50);
  const [dragging, setDragging] = useState(false);
  const [zoom, setZoom] = useState(PICTURE_FIT);
  // Another picture starts at fit (adjusted while rendering, not in an effect).
  const [shown, setShown] = useState(after);
  if (shown !== after) {
    setShown(after);
    setZoom(PICTURE_FIT);
  }
  /** Fingers on the frame, by pointer, as shares of it. */
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  /** What this press moves besides the divider: two fingers zoom, one moves the zoomed pictures. */
  const moving = useRef<{
    from: typeof PICTURE_FIT;
    at: { x: number; y: number };
    gap: number;
  } | null>(null);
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

  /** Where the divider was before this press, for when a second finger makes it a pinch. */
  const posBefore = useRef(50);
  const share = (e: { clientX: number; clientY: number }) => {
    const box = frame.current?.getBoundingClientRect();
    if (!box || box.width === 0 || box.height === 0) return null;
    return {
      x: (e.clientX - box.left) / box.width,
      y: (e.clientY - box.top) / box.height,
      px: box.width,
      py: box.height,
    };
  };
  /** The middle of two fingers and how far apart they are, in pixels. */
  const pair = (px: number, py: number) => {
    const [a, b] = [...fingers.current.values()];
    if (!a || !b) return null;
    return {
      at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      gap: Math.max(1, Math.hypot((a.x - b.x) * px, (a.y - b.y) * py)),
    };
  };
  /** True when this press belongs to the zoom and not to the divider. */
  const zoomDown = (e: PointerEvent<HTMLDivElement>): boolean => {
    const p = zoomWords ? share(e) : null;
    if (!p) return false;
    fingers.current.set(e.pointerId, { x: p.x, y: p.y });
    const two = pair(p.px, p.py);
    if (two) {
      moving.current = { from: zoom, ...two };
      if (dragging) setPos(posBefore.current);
      return true;
    }
    if (zoom.scale === 1 || Math.abs(p.x - pos / 100) * p.px <= DIVIDER_REACH) return false;
    moving.current = { from: zoom, at: { x: p.x, y: p.y }, gap: 0 };
    return true;
  };
  const zoomMove = (e: PointerEvent<HTMLDivElement>): boolean => {
    const from = moving.current;
    const p = from && fingers.current.has(e.pointerId) ? share(e) : null;
    if (!from || !p) return from !== null;
    fingers.current.set(e.pointerId, { x: p.x, y: p.y });
    const two = from.gap > 0 ? pair(p.px, p.py) : null;
    if (two) setZoom(pinchZoom(from.from, WHOLE, from.at, two.at, two.gap / from.gap));
    else if (from.gap === 0)
      setZoom(
        boundZoom(
          { ...from.from, x: from.from.x + p.x - from.at.x, y: from.from.y + p.y - from.at.y },
          WHOLE,
        ),
      );
    return true;
  };
  const release = (e: PointerEvent<HTMLDivElement>) => {
    fingers.current.delete(e.pointerId);
    // The finger left after a pinch does nothing until every finger is lifted.
    if (fingers.current.size === 0) moving.current = null;
    setDragging(false);
  };

  // Ctrl and the wheel (a trackpad's pinch) zoom at the pointer; a plain wheel scrolls the page.
  const zoomable = zoomWords !== undefined;
  useEffect(() => {
    const el = frame.current;
    if (!el || !zoomable) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const box = el.getBoundingClientRect();
      const at =
        box.width > 0 && box.height > 0
          ? { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height }
          : { x: 0.5, y: 0.5 };
      const by = Math.exp(-Math.max(-WHEEL_MAX, Math.min(WHEEL_MAX, e.deltaY)) / 100);
      setZoom((z) => zoomAt(z, WHOLE, at, z.scale * by));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomable]);
  const zoomBy = (step: number) =>
    setZoom((z) => zoomAt(z, WHOLE, { x: 0.5, y: 0.5 }, z.scale + step));
  const drawn = zoomable
    ? { transform: `translate(${zoom.x * 100}%, ${zoom.y * 100}%) scale(${zoom.scale})` }
    : {};
  // The cut is made in the picture's own measure, so it lands under the divider at any zoom.
  const cut = 50 + (pos - 50 - zoom.x * 100) / zoom.scale;

  return (
    <div className={styles.compare}>
      <div
        ref={frame}
        className={styles.compareFrame}
        data-zoomed={zoom.scale > 1 || undefined}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture?.(e.pointerId);
          if (zoomDown(e)) return setDragging(false);
          posBefore.current = pos;
          setDragging(true);
          fromPointer(e);
        }}
        onPointerMove={(e) => {
          if (!zoomMove(e) && dragging) fromPointer(e);
        }}
        onPointerUp={release}
        onPointerCancel={release}
      >
        {/* Signed image links from the API; next/image cannot proxy them. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={before}
          alt={labels.beforeAlt ?? labels.before}
          className={styles.compareImage}
          style={drawn}
          data-compare="before"
          onError={onImageError}
        />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={after}
          alt={afterAlt}
          className={`${styles.compareImage} ${styles.compareAfter}`}
          style={{ clipPath: `inset(0 0 0 ${cut}%)`, ...drawn }}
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
      {zoomWords ? (
        <div className={styles.compareZoom} role="group" aria-label={labels.slider}>
          <button
            type="button"
            aria-label={zoomWords.out}
            disabled={zoom.scale <= 1}
            data-compare-zoom="out"
            onClick={() => zoomBy(-ZOOM_STEP)}
          >
            <Icon name="zoom-out" size={20} />
          </button>
          <button
            type="button"
            aria-label={zoomWords.in}
            disabled={zoom.scale >= PICTURE_ZOOM_MAX}
            data-compare-zoom="in"
            onClick={() => zoomBy(ZOOM_STEP)}
          >
            <Icon name="zoom-in" size={20} />
          </button>
          <button
            type="button"
            aria-label={zoomWords.fit}
            disabled={zoom.scale <= 1}
            data-compare-zoom="fit"
            onClick={() => setZoom(PICTURE_FIT)}
          >
            <Icon name="fullscreen" size={20} />
          </button>
        </div>
      ) : null}
      {help ? <p className={styles.meta}>{help}</p> : null}
    </div>
  );
}
