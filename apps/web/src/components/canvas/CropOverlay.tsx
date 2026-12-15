'use client';

import { CANVAS_EDIT_WORDS as W, type CanvasCropShape } from '@tatva/contracts';
import { scene, type CropInsets } from '@tatva/core';
import { useRef, useState } from 'react';
import {
  lockFor,
  sameWindow,
  SHAPES,
  shapeWindow,
  suggestedWindow,
  type CropStart,
} from './canvas-edit';
import styles from './canvas-edit.module.css';

/** Where the item's top left corner is on the page, how it is turned, and the zoom. */
export interface CropPlace {
  x: number;
  y: number;
  rotation: number;
  scale: number;
}

type Edge = scene.CropEdge;
const HANDLES: { edges: Edge[]; label: string; x: number; y: number; cursor: string }[] = [
  { edges: ['t', 'l'], label: 'Top left corner', x: 0, y: 0, cursor: 'nwse-resize' },
  { edges: ['t'], label: 'Top edge', x: 0.5, y: 0, cursor: 'ns-resize' },
  { edges: ['t', 'r'], label: 'Top right corner', x: 1, y: 0, cursor: 'nesw-resize' },
  { edges: ['r'], label: 'Right edge', x: 1, y: 0.5, cursor: 'ew-resize' },
  { edges: ['b', 'r'], label: 'Bottom right corner', x: 1, y: 1, cursor: 'nwse-resize' },
  { edges: ['b'], label: 'Bottom edge', x: 0.5, y: 1, cursor: 'ns-resize' },
  { edges: ['b', 'l'], label: 'Bottom left corner', x: 0, y: 1, cursor: 'nesw-resize' },
  { edges: ['l'], label: 'Left edge', x: 0, y: 0.5, cursor: 'ew-resize' },
];
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
const NUDGE = 0.01;
const FAR = 0.05;
const pct = (n: number) => `${Math.round(n * 10000) / 100}%`;

/** A button that can be dragged: it reports how far the pointer has gone since it went down. */
function Grip({
  className,
  style,
  label,
  autoFocus,
  testId,
  onStart,
  onDrag,
  onKeyDown,
}: {
  className?: string;
  style: React.CSSProperties;
  label: string;
  autoFocus?: boolean;
  testId?: string;
  onStart: () => void;
  onDrag: (px: number, py: number) => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
}) {
  const at = useRef<{ x: number; y: number } | null>(null);
  const stop = () => {
    at.current = null;
  };
  return (
    <button
      type="button"
      className={className}
      style={style}
      aria-label={label}
      autoFocus={autoFocus}
      data-testid={testId}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        at.current = { x: e.clientX, y: e.clientY };
        onStart();
      }}
      onPointerMove={(e) => {
        if (at.current) onDrag(e.clientX - at.current.x, e.clientY - at.current.y);
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onKeyDown={onKeyDown}
    />
  );
}

/**
 * SMC-04: crop mode. The whole picture lies where it is on the canvas with the part left out dimmed;
 * the window and its eight handles are real buttons, so they take focus, a name and the arrow keys.
 * Nothing changes until Apply (or Enter); Escape and Cancel leave the item as it was.
 */
export function CropOverlay({
  src,
  start,
  place,
  flip,
  focus,
  onApply,
  onCancel,
}: {
  src: string;
  start: CropStart;
  place: CropPlace;
  flip: { x: boolean; y: boolean };
  focus: scene.FocusBox | null;
  onApply: (shown: CropInsets) => void;
  onCancel: () => void;
}) {
  const [shown, setShown] = useState(start.shown);
  const [shape, setShape] = useState<CanvasCropShape>('free');
  /** The window when the pointer went down; a drag is always measured from there. */
  const [from, setFrom] = useState<CropInsets | null>(null);

  const lock = lockFor(start, shape);
  const suggestion = suggestedWindow(start, shape, focus, flip);
  const offer = suggestion && !sameWindow(suggestion, shown) ? suggestion : null;
  const w = start.full.w * place.scale;
  const h = start.full.h * place.scale;
  const turn = (place.rotation * Math.PI) / 180;

  const drag = (edges: Edge[] | null, px: number, py: number) => {
    if (!from) return;
    // The pointer's way across the page, turned back into the picture's own directions.
    const dx = (px * Math.cos(turn) + py * Math.sin(turn)) / w;
    const dy = (py * Math.cos(turn) - px * Math.sin(turn)) / h;
    setShown(
      edges ? scene.resizeInsets(from, edges, dx, dy, lock) : scene.moveInsets(from, dx, dy),
    );
  };
  const keys = (edges: Edge[] | null) => (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      return onApply(shown);
    }
    const a = ARROWS[e.key];
    if (!a) return;
    e.preventDefault();
    // On the window, Shift with an arrow resizes; on an edge, it goes further.
    const step = edges && e.shiftKey ? FAR : NUDGE;
    const [dx, dy] = [a[0] * step, a[1] * step];
    setShown((c) =>
      edges
        ? scene.resizeInsets(c, edges, dx, dy, lock)
        : e.shiftKey
          ? scene.resizeInsets(c, a[0] ? ['r'] : ['b'], dx, dy, lock)
          : scene.moveInsets(c, dx, dy),
    );
  };

  const box = (c: CropInsets) => ({
    left: pct(c.l),
    top: pct(c.t),
    width: pct(1 - c.l - c.r),
    height: pct(1 - c.t - c.b),
  });
  const wide = 1 - shown.l - shown.r;
  const tall = 1 - shown.t - shown.b;
  return (
    <div
      className={styles.crop}
      role="group"
      aria-label="Crop the picture"
      data-testid="canvas-crop"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key !== 'Escape') return;
        e.preventDefault();
        onCancel();
      }}
      onPaste={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        className={styles.picture}
        style={{
          left: place.x,
          top: place.y,
          width: w,
          height: h,
          transform: `rotate(${place.rotation}deg) translate(${start.full.x * place.scale}px, ${start.full.y * place.scale}px)`,
        }}
        data-testid="canvas-crop-picture"
      >
        {/* The canvas file route redirects to a short link, which next/image cannot follow. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt=""
          draggable={false}
          style={{ transform: `scale(${flip.x ? -1 : 1}, ${flip.y ? -1 : 1})` }}
        />
        <div className={styles.out} style={{ left: 0, right: 0, top: 0, height: pct(shown.t) }} />
        <div
          className={styles.out}
          style={{ left: 0, right: 0, bottom: 0, height: pct(shown.b) }}
        />
        <div
          className={styles.out}
          style={{ left: 0, width: pct(shown.l), top: pct(shown.t), bottom: pct(shown.b) }}
        />
        <div
          className={styles.out}
          style={{ right: 0, width: pct(shown.r), top: pct(shown.t), bottom: pct(shown.b) }}
        />
        {offer ? (
          <div className={styles.suggested} style={box(offer)} data-testid="canvas-crop-suggested">
            <span>{W.suggested}</span>
          </div>
        ) : null}
        <Grip
          autoFocus
          className={styles.window}
          style={box(shown)}
          label={`Crop window, ${Math.round(wide * 100)}% wide and ${Math.round(tall * 100)}% high. Arrow keys move it, Shift with an arrow resizes it, Enter applies.`}
          onStart={() => setFrom(shown)}
          onDrag={(px, py) => drag(null, px, py)}
          onKeyDown={keys(null)}
          testId="canvas-crop-window"
        />
        {HANDLES.map((k) => (
          <Grip
            key={k.label}
            className={styles.handle}
            style={{
              left: pct(shown.l + wide * k.x),
              top: pct(shown.t + tall * k.y),
              cursor: k.cursor,
            }}
            label={`${k.label}. Arrow keys move it.`}
            onStart={() => setFrom(shown)}
            onDrag={(px, py) => drag(k.edges, px, py)}
            onKeyDown={keys(k.edges)}
          />
        ))}
      </div>
      <div className={`${styles.bar} ${styles.cropBar}`} role="toolbar" aria-label={W.crop}>
        {start.fixed ? null : (
          <fieldset className={styles.shapes}>
            <legend className="visually-hidden">{W.shape}</legend>
            {SHAPES.map((s) => (
              <label key={s.aspect} className={styles.shape}>
                <input
                  type="radio"
                  name="canvas-crop-shape"
                  checked={shape === s.aspect}
                  onChange={() => {
                    setShape(s.aspect);
                    setShown((c) => shapeWindow(start, c, s.aspect));
                  }}
                />
                <span>{s.label}</span>
              </label>
            ))}
          </fieldset>
        )}
        {offer ? (
          <button type="button" className={styles.button} onClick={() => setShown(offer)}>
            {W.useSuggested}
          </button>
        ) : null}
        {start.fixed ? null : (
          <button
            type="button"
            className={styles.button}
            onClick={() => {
              setShape('free');
              setShown({ t: 0, r: 0, b: 0, l: 0 });
            }}
          >
            {W.whole}
          </button>
        )}
        <button type="button" className={styles.button} onClick={onCancel}>
          {W.cancel}
        </button>
        <button
          type="button"
          className={`${styles.button} ${styles.apply}`}
          onClick={() => onApply(shown)}
        >
          {W.apply}
        </button>
        <p className={styles.keeps}>{W.keeps}</p>
      </div>
    </div>
  );
}
