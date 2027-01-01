'use client';

import type { room } from '@tatva/contracts';
import { Button } from '@tatva/ui-web/ui/Button';
import { useState } from 'react';
import { giveAiConsent, readAiStatus } from '../ai-helpers/ai-client';
import { CONSENT } from '../ai-helpers/copy';
import styles from './room.module.css';

const SAYS = {
  limit:
    'Tatva AI has reached its limit for now, so the built-in reader answered. It does best with one change at a time, in simple words.',
  away: 'Tatva AI did not answer just now, so the built-in reader did. It does best with one change at a time, in simple words.',
} as const;

/** Asks once for a person's yes to Tatva AI, with what would be sent. */
export function AgreeToAi({
  sent,
  fetcher,
  onAgreed,
  onNotNow,
}: {
  sent: string;
  fetcher?: typeof fetch | undefined;
  onAgreed: () => void;
  onNotNow: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const agree = async () => {
    setSaving(true);
    setFailed(false);
    const status = await readAiStatus(fetcher);
    const notice = status.ok ? status.data.consent.notice_id : null;
    if (notice !== null && (await giveAiConsent(notice, fetcher)).ok) return onAgreed();
    setFailed(true);
    setSaving(false);
  };
  return (
    <section className={styles.consent} aria-label={CONSENT.title}>
      <h2>{CONSENT.title}</h2>
      <p>What is sent: {sent}</p>
      <p>{CONSENT.whoProvider} It may be processed outside India.</p>
      <p>You can turn this off any time in Account.</p>
      {failed ? <p role="alert">{CONSENT.failed}</p> : null}
      <div className={styles.answers}>
        <Button
          variant="secondary"
          size="sm"
          loading={saving}
          loadingLabel={CONSENT.agreeing}
          onClick={() => void agree()}
        >
          {CONSENT.agree}
        </Button>
        <Button variant="tertiary" size="sm" disabled={saving} onClick={onNotNow}>
          {CONSENT.notNow}
        </Button>
      </div>
    </section>
  );
}

/**
 * Who answered, when it was not Tatva AI. A person who has not agreed to Tatva AI is told
 * what would be sent, and asked once; without it the room works as it does with the built-in reader.
 */
export function LiveLine({
  live,
  fetcher,
}: {
  live: room.Reply['live'];
  fetcher?: typeof fetch | undefined;
}) {
  const [ask, setAsk] = useState<'no' | 'open' | 'agreed' | 'not-now'>('no');
  if (ask === 'agreed' && live !== 'used')
    return (
      <p className={styles.quiet} role="status">
        Thank you. Tatva AI reads your next message.
      </p>
    );
  if (live === 'limit' || live === 'away') return <p className={styles.quiet}>{SAYS[live]}</p>;
  if (live !== 'consent' || ask === 'not-now') return null;
  if (ask === 'no')
    return (
      <p className={styles.quiet}>
        The built-in reader answered.{' '}
        <button type="button" className={styles.link} onClick={() => setAsk('open')}>
          Let Tatva AI read what I write
        </button>
      </p>
    );
  return (
    <AgreeToAi
      sent="this room, its prices and what you wrote about it. Phone numbers and email addresses are taken out first."
      fetcher={fetcher}
      onAgreed={() => setAsk('agreed')}
      onNotNow={() => setAsk('not-now')}
    />
  );
}
