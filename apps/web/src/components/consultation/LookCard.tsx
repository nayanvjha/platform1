'use client';

import type { PublicImage } from '@tatva/contracts';
import { useEffect, useState } from 'react';
import styles from '../plan-studio/studio.module.css';
import { threadApi } from './consultation-client';
import { CONSULT_COPY } from './consultation-copy';

export interface ShownLook {
  image: PublicImage | null;
  styles: string[];
  credit: string | null;
}

/** INT-03 FR-6 (web): the look on a request, before it is sent and on the conversation after. */
export function LookCard({ look, onRemove }: { look: ShownLook; onRemove?: () => void }) {
  return (
    <section aria-labelledby="look-title" data-testid="look-card">
      <h2 id="look-title">{CONSULT_COPY.lookTitle}</h2>
      {look.image ? (
        // eslint-disable-next-line @next/next/no-img-element -- short-lived public image address
        <img src={look.image.url} alt={look.image.alt} width={120} />
      ) : null}
      {look.styles.length ? <p>{look.styles.join(', ')}</p> : null}
      {look.credit ? <p className={styles.caption}>{look.credit}</p> : null}
      {onRemove ? (
        <button type="button" className={styles.btnGhost} onClick={onRemove}>
          {CONSULT_COPY.lookRemove}
        </button>
      ) : null}
    </section>
  );
}

/** On the conversation, for both people. Nothing when none was sent. */
export function ThreadLook({ conversationId }: { conversationId: string }) {
  const [look, setLook] = useState<ShownLook | null>(null);
  useEffect(() => {
    let live = true;
    void threadApi.look(conversationId).then((r) => {
      if (live && r.ok) setLook(r.data);
    });
    return () => {
      live = false;
    };
  }, [conversationId]);
  return look ? <LookCard look={look} /> : null;
}
