'use client';

import { formatInr, type FirmQuoteRates, type FirmRepriced } from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { dayText } from '@/lib/job-estimate';
import styles from '../quote.module.css';
import { FIRM_PATHS, firmProblem } from './firm-client';
import { ratesApi } from './rates-api';

const lines = (n: number) => `${n} ${n === 1 ? 'line' : 'lines'}`;

/**
 * Which rate version each line of a quote came from, with its last day. The firm reads it;
 * the quote its client opens never carries it. A draft can take the rates of the version used now,
 * and only when a person asks.
 */
export function QuoteRates({
  firmId,
  jobId,
  version,
  draft,
  onChanged,
}: {
  firmId: string;
  jobId: string;
  version: number;
  /** The person may change this draft. */
  draft: boolean;
  onChanged?: () => void;
}) {
  const api = useMemo(() => ratesApi(firmId), [firmId]);
  const [data, setData] = useState<FirmQuoteRates | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<FirmRepriced | null>(null);
  const [error, setError] = useState<string | null>(null);
  const read = useCallback(() => api.quoteRates(jobId, version), [api, jobId, version]);
  useEffect(() => {
    let live = true;
    void read().then((r) => live && setData(r.ok ? r.data : null));
    return () => {
      live = false;
    };
  }, [read]);
  if (!data) return null;
  const old = data.books.some((b) => b.version !== data.in_use);
  const reprice = async () => {
    setBusy(true);
    setError(null);
    const r = await api.reprice(jobId);
    if (r.ok) {
      setDone(r.data);
      const next = await read();
      if (next.ok) setData(next.data);
      onChanged?.();
    } else setError(firmProblem(r));
    setBusy(false);
  };
  return (
    <section className={styles.summary} aria-labelledby={`rates-of-${version}`}>
      <h3 id={`rates-of-${version}`} className="t-title-3">
        Where the rates {draft ? 'of the draft ' : ''}come from
      </h3>
      <ul className={styles.tight} data-testid="quote-rates">
        {data.books.map((b) => (
          <li key={b.version}>
            {lines(b.lines)} from{' '}
            <Link href={FIRM_PATHS.rateBook(firmId, b.version)}>
              version {b.version}, {b.name}
            </Link>
            {b.withdrawn
              ? '. You have withdrawn this version since'
              : b.ended
                ? `. Its last day was ${dayText(b.ends_on)}`
                : `, good until ${dayText(b.ends_on)}`}
            .
          </li>
        ))}
        {data.typed > 0 ? <li>{lines(data.typed)} with a rate you typed.</li> : null}
        {data.needed > 0 ? (
          <li>
            <strong>Rate needed</strong> on {lines(data.needed)}.
          </li>
        ) : null}
      </ul>
      <p className={styles.small}>Your client does not see this.</p>
      {draft && old && data.in_use !== null ? (
        <div>
          <button
            type="button"
            className={buttonClass('secondary')}
            disabled={busy}
            onClick={() => void reprice()}
          >
            {busy ? 'Saving' : `Take the rates of version ${data.in_use}`}
          </button>
        </div>
      ) : null}
      {done ? (
        <div role="status" data-testid="repriced">
          <p>
            {done.changed.length === 0
              ? 'No rate is different.'
              : `${lines(done.changed.length)} changed to version ${done.book_version}.`}
          </p>
          <ul>
            {done.changed.map((c, i) => (
              <li key={i}>
                {c.label}: {formatInr(c.was_paise)} is now {formatInr(c.now_paise)}
              </li>
            ))}
          </ul>
          {done.kept.length > 0 ? (
            <p>
              Not in version {done.book_version}, so the old rate stays: {done.kept.join('; ')}.
            </p>
          ) : null}
        </div>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
    </section>
  );
}
