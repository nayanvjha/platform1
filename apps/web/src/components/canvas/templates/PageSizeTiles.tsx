'use client';

import { scene } from '@tatva/core';
import { useId, useState } from 'react';
import { customPage } from './template-model';
import canvas from '../canvas.module.css';
import { TEMPLATE_COPY as C } from './template-copy';
import styles from './templates.module.css';

/**
 * SMC-02 (S-11): page sizes as labelled tiles, each drawn in its own proportions, with a custom size
 * in millimetres. Used to start a blank page and to change the page of a selected frame.
 */
export function PageSizeTiles({
  current,
  disabled = false,
  onPick,
}: {
  current: scene.Artboard | null;
  disabled?: boolean;
  onPick: (page: scene.Artboard) => void;
}) {
  const [custom, setCustom] = useState(false);
  const [size, setSize] = useState({ width: '', height: '' });
  const [wrong, setWrong] = useState<{ error: string; field: 'width' | 'height' } | null>(null);
  const errorId = useId();
  const submit = () => {
    const r = customPage(size.width, size.height);
    if ('error' in r) return setWrong(r);
    setWrong(null);
    onPick(r.page);
  };
  return (
    <div role="group" aria-label={C.pageSize} className={styles.sizes} data-testid="page-sizes">
      <ul className={styles.tiles}>
        {scene.ARTBOARD_PRESET_IDS.map((id) => {
          const turned =
            current?.preset === id && current.width_mm !== scene.ARTBOARD_PRESETS[id].width_mm;
          const page = scene.artboard(id, turned);
          return (
            <li key={id}>
              <button
                type="button"
                className={styles.tile}
                aria-pressed={current?.preset === id}
                disabled={disabled}
                onClick={() => onPick(page)}
              >
                <Shape page={page} />
                <span>{scene.ARTBOARD_PRESETS[id].label}</span>
              </button>
            </li>
          );
        })}
        <li>
          <button
            type="button"
            className={styles.tile}
            aria-pressed={current?.preset === 'custom'}
            aria-expanded={custom}
            disabled={disabled}
            onClick={() => setCustom((v) => !v)}
          >
            <Shape
              page={current?.preset === 'custom' ? current : scene.artboard('square')}
              dashed
            />
            <span>{C.custom}</span>
          </button>
        </li>
      </ul>
      {custom ? (
        <form
          className={styles.custom}
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          {(['width', 'height'] as const).map((f) => (
            <label key={f}>
              <span>{f === 'width' ? C.width : C.height}</span>
              <input
                inputMode="decimal"
                value={size[f]}
                aria-invalid={wrong?.field === f}
                aria-describedby={wrong?.field === f ? errorId : undefined}
                onChange={(e) => setSize((s) => ({ ...s, [f]: e.target.value }))}
              />
            </label>
          ))}
          <button type="submit" className={canvas.textButton} disabled={disabled}>
            {C.useSize}
          </button>
          <p id={errorId} role="alert" className={styles.error}>
            {wrong?.error}
          </p>
        </form>
      ) : null}
    </div>
  );
}

/** The page's own proportions as an outline. */
function Shape({ page, dashed = false }: { page: scene.Artboard; dashed?: boolean }) {
  const long = Math.max(page.width_mm, page.height_mm);
  const side = (mm: number) => `${(mm / long) * 100}%`;
  return (
    <span className={styles.shape} aria-hidden="true">
      <span
        data-dashed={dashed || undefined}
        style={{ width: side(page.width_mm), height: side(page.height_mm) }}
      />
    </span>
  );
}

/** The page of a selected frame, with a way to turn it on its side. */
export function FramePageSize({
  frame,
  disabled,
  onPick,
}: {
  frame: scene.SceneElement;
  disabled: boolean;
  onPick: (page: scene.Artboard) => void;
}) {
  const page = scene.pageOf(frame);
  return (
    <section className={styles.framePage} aria-label={C.page}>
      <h2 className={canvas.panelTitle}>{C.pageSize}</h2>
      <p className={styles.line}>{page ? scene.pageWords(page) : C.noSize}</p>
      {page && page.width_mm !== page.height_mm ? (
        <button
          type="button"
          className={canvas.textButton}
          disabled={disabled}
          onClick={() => onPick({ ...page, width_mm: page.height_mm, height_mm: page.width_mm })}
        >
          {C.turn}
        </button>
      ) : null}
      <PageSizeTiles current={page} disabled={disabled} onPick={onPick} />
    </section>
  );
}
