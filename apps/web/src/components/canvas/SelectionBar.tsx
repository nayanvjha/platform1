'use client';

import { CANVAS_EDIT_WORDS as W } from '@tatva/contracts';
import { scene } from '@tatva/core';
import { Icon } from '@tatva/icons/web';
import { useState } from 'react';
import { canFade, fadeProps, flipProps, hasPicture } from './canvas-edit';
import styles from './canvas-edit.module.css';

/**
 * SMC-04 (F-45): what can be done to the one selected item, over the canvas: crop and flip for a
 * picture, opacity for a picture, shape, words or colour. Each is one undo step. The slider shows its
 * effect while it moves (`onFade`) and is kept when it is let go.
 */
export function SelectionBar({
  el,
  onCrop,
  onProps,
  onFade,
}: {
  el: scene.SceneElement;
  onCrop: () => void;
  onProps: (props: Record<string, unknown>) => void;
  onFade: (opacity: number) => void;
}) {
  const stored = scene.opacityOf(el.props);
  const [moving, setMoving] = useState<number | null>(null);
  const shown = moving ?? stored;
  const keep = () => {
    if (moving === null) return;
    if (moving !== stored) onProps(fadeProps(el, moving));
    setMoving(null);
  };
  const flip = scene.flipOf(el.props);
  return (
    <div
      className={styles.bar}
      role="toolbar"
      aria-label="Selected item"
      data-testid="canvas-selection-bar"
      onKeyDown={(e) => e.stopPropagation()}
    >
      {hasPicture(el) ? (
        <>
          <button type="button" className={styles.button} onClick={onCrop}>
            <Icon name="crop" size={16} /> {W.crop}
          </button>
          <button
            type="button"
            className={styles.button}
            aria-pressed={flip.x}
            onClick={() => onProps(flipProps(el, 'x'))}
          >
            {W.flipX}
          </button>
          <button
            type="button"
            className={styles.button}
            aria-pressed={flip.y}
            onClick={() => onProps(flipProps(el, 'y'))}
          >
            {W.flipY}
          </button>
        </>
      ) : null}
      {canFade(el) ? (
        <label className={styles.fade}>
          {W.opacity}
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={Math.round(shown * 100)}
            aria-valuetext={`${Math.round(shown * 100)}%`}
            onChange={(e) => {
              const o = Number(e.target.value) / 100;
              setMoving(o);
              onFade(o);
            }}
            onPointerUp={keep}
            onKeyUp={keep}
            onBlur={keep}
          />
          <span className={styles.value} aria-hidden="true">
            {Math.round(shown * 100)}%
          </span>
        </label>
      ) : null}
    </div>
  );
}
