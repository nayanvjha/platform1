'use client';

import type { CanvasExport } from '@tatva/contracts';
import { useOnline } from '@tatva/ui-web/ui/useOnline';
import { useEffect, useRef, useState } from 'react';
import { readExport, startExport } from './canvas-client';
import styles from './canvas.module.css';
import polished from './polish.module.css';

/** The phone's words (MB-05 "Share palette"), with a download where the phone opens its share menu. */
export const SHARE_PALETTE_COPY = {
  share: 'Share palette',
  making: 'Making the picture',
  hint: 'Makes a picture of the colours on your moodboard, to send to anyone.',
  ready: 'The picture is ready.',
  download: 'Download palette (PNG)',
  failed: 'The picture was not made. Try again.',
  active: 'Another export of this moodboard is still running. Try again when it finishes.',
  limit: 'You have made 10 files this hour. Try again later.',
  offline: 'You are offline. Connect to share the palette.',
  saving: 'Saving your moodboard first.',
} as const;
const W = SHARE_PALETTE_COPY;

const POLL_MS = 1500;
/** About a minute, as on the phone. */
const MAX_READS = 40;
/** Asking again cannot help: signed out, not allowed, or gone. */
const NO_USE = [401, 403, 404];
const DONE: readonly CanvasExport['status'][] = ['ready', 'failed', 'cancelled'];

/**
 * MB-05 FR-7 on the web: the colours on the moodboard as one PNG strip, made by the export route.
 * Nothing is drawn while the moodboard holds no colour.
 */
export function SharePalette({
  docId,
  ids,
  saved,
}: {
  docId: string;
  /** The swatches to share (`scene.swatchesToShare`). */
  ids: string[];
  /** The server has every change, so the picture shows what is on the screen. */
  saved: boolean;
}) {
  const online = useOnline();
  const [state, setState] = useState<'idle' | 'making' | { url: string }>('idle');
  const [problem, setProblem] = useState('');
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const make = async () => {
    setProblem('');
    setState('making');
    const started = await startExport(docId, {
      format: 'png',
      scope: { kind: 'selection', ids },
      scale: 2,
      save_to_project: false,
    });
    if (!live.current) return;
    const stop = (words: string) => {
      setState('idle');
      setProblem(words);
    };
    if (!started.ok)
      return stop(
        started.code === 'CANVAS_EXPORT_ACTIVE'
          ? W.active
          : started.code === 'RATE_LIMITED'
            ? W.limit
            : W.failed,
      );
    let file = started.data;
    for (let n = 0; n < MAX_READS && !DONE.includes(file.status); n++) {
      await new Promise((r) => setTimeout(r, POLL_MS));
      const r = await readExport(file.id);
      if (!live.current) return;
      // One read that fails asks again: the picture is still being made on the server.
      if (r.ok) file = r.data;
      else if (NO_USE.includes(r.status)) break;
    }
    if (file.status !== 'ready' || !file.download_url) return stop(W.failed);
    setState({ url: file.download_url });
  };

  if (ids.length === 0) return null;
  const making = state === 'making';
  return (
    <div className={styles.fields} data-testid="share-palette">
      <p className={styles.muted}>{W.hint}</p>
      {typeof state === 'object' ? (
        <a
          className={`${styles.primary} ${polished.download}`}
          href={state.url}
          download="tatva-palette.png"
        >
          {W.download}
        </a>
      ) : (
        <button
          type="button"
          className={styles.textButton}
          disabled={making || !online || !saved}
          onClick={() => void make()}
        >
          {making ? W.making : W.share}
        </button>
      )}
      <p className={styles.muted} role="status">
        {problem ||
          (typeof state === 'object' ? W.ready : !online ? W.offline : saved ? '' : W.saving)}
      </p>
    </div>
  );
}
