'use client';

import {
  PLAN_PICTURE_SIZE,
  PlanPictureList,
  PlanPictureResult,
  type PlanCamera,
  type PlanPictureItem,
} from '@tatva/contracts';
import { Icon } from '@tatva/icons/web';
import { useCallback, useEffect, useRef, useState } from 'react';
import { readRun, uploadRoomPhoto } from '@/components/ai-helpers/ai-client';
import { memberFetch } from '@/lib/member-api';
import {
  cropFrame,
  PICTURE_COPY,
  pictureError,
  runFinished,
  type PictureState,
} from './picture-capture';
import styles from './picture.module.css';

/** What the editor gives the 3D view for "Picture from this view" (only with the switch on). */
export interface View3DPicture {
  /** The plan saved to the member's account. */
  planId: string;
  /** The account version this browser last saved (null while not linked). */
  savedVersion: () => number | null;
  /** A change is still being saved. */
  unsaved: boolean;
  saveNow: () => void;
  fetcher?: typeof fetch;
  /** Test seam: the wait between status reads (ms). */
  pollMs?: number;
}

/** What the 3D view hands over at the moment of the press. */
export interface ViewCapture {
  canvas: HTMLCanvasElement;
  camera: PlanCamera;
  fov_deg: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const key = () => crypto.randomUUID();

/** The 3D view's canvas cut and scaled to the one picture size, as a PNG file. */
async function capturePng(c: ViewCapture): Promise<{ file: File; fov_deg: number } | null> {
  const f = cropFrame(c.canvas.width, c.canvas.height, c.fov_deg);
  const out = document.createElement('canvas');
  out.width = PLAN_PICTURE_SIZE.width_px;
  out.height = PLAN_PICTURE_SIZE.height_px;
  const g = out.getContext('2d');
  if (!g) return null;
  g.drawImage(c.canvas, f.sx, f.sy, f.sw, f.sh, 0, 0, out.width, out.height);
  const blob: Blob | null = await new Promise((r) => out.toBlob(r, 'image/png'));
  if (!blob) return null;
  return { file: new File([blob], 'view.png', { type: 'image/png' }), fov_deg: f.fov_deg };
}

/**
 * AHS-P07.1: "Picture from this view" in the 3D view. Saves first if a change is waiting, takes the
 * view at the current camera, uploads it as a private file, asks for one Tatva AI visual idea made
 * from it and shows the result with the label "Tatva AI visual idea". The picture never changes
 * the plan. Progress is a status line (no animation), so reduced motion needs nothing extra.
 */
export function PictureFromView({
  picture,
  capture,
  goTo,
}: {
  picture: View3DPicture;
  capture: () => ViewCapture | null;
  /** AHS-P07.3: moves the 3D view to a picture's camera (for "Make again from this view"). */
  goTo?: (camera: PlanCamera) => void;
}) {
  const [state, setState] = useState<PictureState>({ kind: 'idle' });
  // AHS-P07.3: the shown picture's drift and staleness, read from the picture list.
  const [read, setRead] = useState<{ runId: string; item: PlanPictureItem | null } | null>(null);
  const readFor = useRef<{ runId: string; version: number | null } | null>(null);
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );
  const set = (s: PictureState) => {
    if (live.current) setState(s);
  };
  const busy =
    state.kind === 'saving' ||
    state.kind === 'capturing' ||
    state.kind === 'uploading' ||
    state.kind === 'waiting';

  const start = useCallback(async () => {
    const { planId, fetcher, pollMs = 3000 } = picture;
    const version = picture.savedVersion();
    if (picture.unsaved || version === null) {
      picture.saveNow();
      set({ kind: 'saving' });
      return;
    }
    set({ kind: 'capturing' });
    const view = capture();
    const png = view ? await capturePng(view).catch(() => null) : null;
    if (!view || !png) return set({ kind: 'error', message: PICTURE_COPY.errors.capture });
    set({ kind: 'uploading' });
    const up = await uploadRoomPhoto(png.file, fetcher, { purpose: 'ai_input' });
    if (!up.ok) return set({ kind: 'error', message: pictureError(up.code) });
    const body = {
      version,
      camera: view.camera,
      fov_deg: png.fov_deg,
      render_file_id: up.fileId,
    };
    const idem = key();
    // The upload is scanned before it may be used: a render not ready yet is asked again.
    let made: PlanPictureResult | null = null;
    for (let i = 0; i < 10 && !made; i++) {
      const r = await memberFetch(
        `/plans/${encodeURIComponent(planId)}/pictures`,
        PlanPictureResult,
        { method: 'POST', body, headers: { 'Idempotency-Key': idem } },
        fetcher,
      );
      if (r.ok) made = r.data;
      else if (r.code === 'INVALID_STATE' && r.details?.reason === 'render_not_ready')
        await sleep(Math.min(pollMs, 1500));
      else return set({ kind: 'error', message: pictureError(r.code, r.details?.reason) });
    }
    if (!made) return set({ kind: 'error', message: PICTURE_COPY.errors.generic });
    set({ kind: 'waiting', runId: made.run_id });
    for (let i = 0; i < 120; i++) {
      const run = await readRun(made.run_id, fetcher);
      if (!live.current) return;
      if (run.ok && runFinished(run.data.status)) {
        const out = run.data.outputs.find((o) => o.file_id);
        if (run.data.status === 'done' && out?.file_id)
          return set({ kind: 'done', runId: made.run_id, fileId: out.file_id });
        return set({ kind: 'error', message: PICTURE_COPY.errors.failed });
      }
      await sleep(pollMs);
    }
    set({ kind: 'error', message: PICTURE_COPY.errors.failed });
  }, [picture, capture]);

  // A save asked for by the press: take the picture once it has landed.
  useEffect(() => {
    if (state.kind === 'saving' && !picture.unsaved && picture.savedVersion() !== null)
      void start();
  }, [state.kind, picture, start]);

  // AHS-P07.3: read the shown picture's drift and staleness once it is done, and again each time
  // the plan's saved version moves on while the card is open (staleness is computed on read).
  const savedVersion = picture.savedVersion();
  useEffect(() => {
    if (state.kind !== 'done') {
      readFor.current = null;
      return;
    }
    const last = readFor.current;
    if (last && last.runId === state.runId && last.version === savedVersion) return;
    readFor.current = { runId: state.runId, version: savedVersion };
    const runId = state.runId;
    void memberFetch(
      `/plans/${encodeURIComponent(picture.planId)}/pictures`,
      PlanPictureList,
      undefined,
      picture.fetcher,
    ).then((r) => {
      if (!live.current || !r.ok) return;
      setRead({ runId, item: r.data.items.find((i) => i.run_id === runId) ?? null });
    });
  }, [state, savedVersion, picture.planId, picture.fetcher]);

  // Only the shown picture's own read counts (a new picture starts with none).
  const item = state.kind === 'done' && read?.runId === state.runId ? read.item : null;
  const remake = () => {
    const camera = item?.camera;
    if (camera && goTo) {
      goTo(camera);
      // Two frames: the view draws at the picture's camera before it is taken.
      requestAnimationFrame(() => requestAnimationFrame(() => void start()));
    } else void start();
  };
  const loose = item?.drift?.verdict === 'loose';
  const stale = item !== null && item.staleness !== 'current';

  const line =
    state.kind === 'saving'
      ? PICTURE_COPY.saving
      : state.kind === 'capturing'
        ? PICTURE_COPY.capturing
        : state.kind === 'uploading'
          ? PICTURE_COPY.uploading
          : state.kind === 'waiting'
            ? PICTURE_COPY.waiting
            : null;

  return (
    <div className={styles.root} data-testid="picture-from-view">
      <button
        type="button"
        className={styles.button}
        disabled={busy}
        aria-busy={busy}
        onClick={() => void start()}
      >
        <Icon name="image" size={16} />
        {PICTURE_COPY.button}
      </button>
      <p className={styles.status} role="status" aria-live="polite">
        {line ? (
          <>
            <Icon name="loading" size={16} />
            {line}
          </>
        ) : null}
      </p>
      {state.kind === 'error' ? (
        <p className={styles.alert} role="alert">
          <Icon name="status-warning" size={16} />
          {state.message}
          <button type="button" className={styles.link} onClick={() => void start()}>
            {PICTURE_COPY.again}
          </button>
        </p>
      ) : null}
      {state.kind === 'done' ? (
        <figure className={styles.result} data-testid="picture-result">
          <span className={styles.label}>
            {PICTURE_COPY.label}
            {loose ? <span className={styles.qualifier}>{PICTURE_COPY.loose}</span> : null}
          </span>
          {stale ? (
            <p className={styles.stale} data-testid="picture-stale">
              <Icon name="status-warning" size={16} />
              {PICTURE_COPY.stale}
              <button type="button" className={styles.link} onClick={remake}>
                {PICTURE_COPY.remake}
              </button>
            </p>
          ) : null}
          {/* A private file through the session's own signed link (no image optimiser). */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className={styles.image}
            src={`/api/v1/files/${encodeURIComponent(state.fileId)}?variant=display`}
            alt={PICTURE_COPY.alt}
            width={PLAN_PICTURE_SIZE.width_px}
            height={PLAN_PICTURE_SIZE.height_px}
          />
          <figcaption className={styles.note}>{PICTURE_COPY.done}</figcaption>
          <button type="button" className={styles.link} onClick={() => set({ kind: 'idle' })}>
            {PICTURE_COPY.close}
          </button>
        </figure>
      ) : null}
    </div>
  );
}
