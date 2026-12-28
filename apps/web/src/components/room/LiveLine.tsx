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
  const [ask, setAsk] = useState<'no' | 'open' | 'saving' | 'agreed' | 'not-now'>('no');
  const [failed, setFailed] = useState(false);
  if (ask === 'agreed' && live !== 'used')
    return (
      <p className={styles.quiet} role="status">
        Thank you. Tatva AI reads your next message.
      </p>
    );
  if (live === 'limit' || live === 'away') return <p className={styles.quiet}>{SAYS[live]}</p>;
  if (live !== 'consent' || ask === 'not-now') return null;
  const agree = async () => {
    setAsk('saving');
    setFailed(false);
    const status = await readAiStatus(fetcher);
    const notice = status.ok ? status.data.consent.notice_id : null;
    const ok = notice !== null && (await giveAiConsent(notice, fetcher)).ok;
    setFailed(!ok);
    setAsk(ok ? 'agreed' : 'open');
  };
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
    <section className={styles.consent} aria-label={CONSENT.title}>
      <h2>{CONSENT.title}</h2>
      <p>
        What is sent: this room, its prices and what you wrote about it. Phone numbers and email
        addresses are taken out first.
      </p>
      <p>{CONSENT.whoProvider} It may be processed outside India.</p>
      <p>You can turn this off any time in Account.</p>
      {failed ? <p role="alert">{CONSENT.failed}</p> : null}
      <div className={styles.answers}>
        <Button
          variant="secondary"
          size="sm"
          loading={ask === 'saving'}
          loadingLabel={CONSENT.agreeing}
          onClick={() => void agree()}
        >
          {CONSENT.agree}
        </Button>
        <Button
          variant="tertiary"
          size="sm"
          disabled={ask === 'saving'}
          onClick={() => setAsk('not-now')}
        >
          {CONSENT.notNow}
        </Button>
      </div>
    </section>
  );
}
