'use client';

import { ConsultationRequest } from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { useState } from 'react';
import { requestFacts, requestStatus } from '@/components/consultation/consultation-copy';
import { memberFetch } from '@/lib/member-api';
import styles from './pro-pipeline.module.css';

type Read = 'closed' | 'loading' | 'failed' | 'gone' | ConsultationRequest;

/**
 * HZ-10 section 6 on the web: the consultation card on a lead, opened in place: the client's own
 * answers to the request form, and nothing they did not give. Read when it is opened, so a board of
 * many leads stays one read.
 */
export function LeadRequest({ conversationId, name }: { conversationId: string; name: string }) {
  const [read, setRead] = useState<Read>('closed');
  const load = async () => {
    setRead('loading');
    const r = await memberFetch(
      `/conversations/${conversationId}/consultation`,
      ConsultationRequest,
    );
    setRead(r.ok ? r.data : r.status === 404 ? 'gone' : 'failed');
  };
  return (
    <details
      className={styles.request}
      onToggle={(e) => {
        if (e.currentTarget.open && read === 'closed') void load();
      }}
    >
      <summary aria-label={`What ${name} asked for`}>What they asked for</summary>
      <div aria-live="polite">
        {read === 'closed' || read === 'loading' ? (
          <p className={styles.muted}>Loading the request.</p>
        ) : read === 'gone' ? (
          <p className={styles.muted}>This request is no longer available.</p>
        ) : read === 'failed' ? (
          <>
            <p className={styles.muted}>The request did not load. Check your connection.</p>
            <button type="button" className={buttonClass('secondary')} onClick={() => void load()}>
              Try again
            </button>
          </>
        ) : (
          <ul className={styles.plain}>
            <li className={styles.muted}>{requestStatus(read, true)}</li>
            {requestFacts(read).map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
