'use client';

import {
  FIRM_RATE_BOOK_STATE_TEXT,
  formatInr,
  QUOTATION_UNIT_LABEL,
  type FirmRateBook,
  type FirmRateBookSummary,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { Dialog } from '@tatva/ui-web/ui/Dialog';
import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';
import { dayText } from '@/lib/job-estimate';
import styles from '../quote.module.css';
import spine from '../spine.module.css';
import { FIRM_PATHS, firmProblem } from './firm-client';
import own from './firm-rates.module.css';
import { gstText, RateFile } from './RateFile';
import { ratesApi, type RatesApi } from './rates-api';
import { useFirmRead } from './use-firm-read';

const rates = (n: number) => `${n} ${n === 1 ? 'rate' : 'rates'}`;

/** The firm's rate versions, and loading a new file. */
export function FirmRatesPage({ firmId }: { firmId: string }) {
  const api = useMemo(() => ratesApi(firmId), [firmId]);
  const { data, again, wait } = useFirmRead(api.list);
  const [open, setOpen] = useState<FirmRateBook | null>(null);
  if (!data) return wait;
  return (
    <article className={spine.page} aria-labelledby="rates-title">
      <Link href={FIRM_PATHS.firm(firmId)}>Your firm</Link>
      <h1 id="rates-title" className="t-title-1">
        Your rates
      </h1>
      <p className={styles.muted}>
        Only people of your firm who write prices see these. Your clients and Tatva’s other firms
        never do.
      </p>
      {open ? (
        <p role="status">
          Version {open.version} is saved with {rates(open.rates)}.{' '}
          <Link href={FIRM_PATHS.rateBook(firmId, open.version)}>Open version {open.version}</Link>
        </p>
      ) : null}
      <Versions books={data.data} href={(v) => FIRM_PATHS.rateBook(firmId, v)} />
      <RateFile
        // Empty again after a version was made.
        key={data.data[0]?.version ?? 0}
        api={api}
        next={(data.data[0]?.version ?? 0) + 1}
        onSaved={(b) => {
          setOpen(b);
          again();
        }}
      />
    </article>
  );
}

export function Versions({
  books,
  href,
}: {
  books: FirmRateBookSummary[];
  href: (version: number) => string;
}) {
  if (books.length === 0)
    return (
      <p>You have no rates in Tatva yet. A quote says “Rate needed” until you type or load them.</p>
    );
  return (
    <ul className={styles.rows} data-testid="rate-versions">
      {books.map((b) => (
        <li key={b.version} className={styles.row}>
          <span className={styles.tight}>
            <Link href={href(b.version)} className={styles.source}>
              Version {b.version}: {b.name}
            </Link>
            <span className={styles.small}>
              {rates(b.rates)}
              {b.city ? `, ${b.city}` : ''}, {dayText(b.starts_on)} to {dayText(b.ends_on)}. Added
              by {b.made_by ?? 'someone who has left'}
            </span>
          </span>
          <span className={styles.evidence}>{FIRM_RATE_BOOK_STATE_TEXT[b.state]}</span>
        </li>
      ))}
    </ul>
  );
}

/** One version: its rates, a copy as a file, and withdrawing it. */
export function FirmRateBookPage({ firmId, version }: { firmId: string; version: number }) {
  const api = useMemo(() => ratesApi(firmId), [firmId]);
  const { data, again, wait } = useFirmRead(useCallback(() => api.get(version), [api, version]));
  if (!data) return wait;
  return (
    <article className={spine.page} aria-labelledby="book-title">
      <Link href={FIRM_PATHS.rates(firmId)}>Your rates</Link>
      <RateBook book={data} api={api} again={again} />
    </article>
  );
}

export function RateBook({
  book,
  api,
  again,
}: {
  book: FirmRateBook;
  api: RatesApi;
  again: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState(200);
  const save = async () => {
    setBusy(true);
    setError(null);
    const r = await api.export(book.version);
    setBusy(false);
    if (!r.ok) return setError(firmProblem(r));
    const url = URL.createObjectURL(new Blob([r.data.csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = r.data.file_name;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <>
      <div className={spine.head}>
        <h1 id="book-title" className="t-title-1">
          Version {book.version}: {book.name}
        </h1>
        <span className={styles.evidence}>{FIRM_RATE_BOOK_STATE_TEXT[book.state]}</span>
      </div>
      <p className={styles.muted}>
        From {book.file_name}. {rates(book.rates)}
        {book.left_out > 0
          ? `, with ${book.left_out} ${book.left_out === 1 ? 'row' : 'rows'} left out`
          : ''}
        {book.city ? `, for ${book.city}` : ''}. {dayText(book.starts_on)} to{' '}
        {dayText(book.ends_on)}. A saved version never changes: load a new file to change a rate.
      </p>
      <div className={styles.actions}>
        <button
          type="button"
          className={buttonClass('secondary')}
          disabled={busy}
          onClick={() => void save()}
        >
          Download as CSV
        </button>
        {book.state !== 'withdrawn' ? (
          <button
            type="button"
            className={buttonClass('tertiary')}
            disabled={busy}
            onClick={() => setAsking(true)}
          >
            Withdraw this version
          </button>
        ) : null}
      </div>
      {error && !asking ? <p role="alert">{error}</p> : null}
      <div className={own.scroll}>
        <table className={own.table} data-testid="rate-rows">
          <thead>
            <tr>
              <th scope="col">Item</th>
              <th scope="col" className={own.num}>
                Rate before GST
              </th>
              <th scope="col">GST</th>
            </tr>
          </thead>
          <tbody>
            {book.rows.slice(0, shown).map((r) => (
              <tr key={r.id}>
                <td>
                  {r.name}
                  <br />
                  <span className={styles.small}>
                    {[r.category, r.spec].filter(Boolean).join(', ')}
                  </span>
                </td>
                <td className={own.num} data-label="Rate before GST">
                  {formatInr(r.rate_paise)} per {QUOTATION_UNIT_LABEL[r.unit]}
                  {r.gst_included ? (
                    <>
                      <br />
                      <span className={styles.small}>{formatInr(r.stated_paise)} with GST</span>
                    </>
                  ) : null}
                </td>
                <td data-label="GST">{gstText(r)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {book.rows.length > shown ? (
        <div>
          <button
            type="button"
            className={buttonClass('secondary')}
            onClick={() => setShown(shown + 500)}
          >
            Show more ({book.rows.length - shown} left)
          </button>
        </div>
      ) : null}
      <Dialog
        open={asking}
        destructive
        title={`Withdraw version ${book.version}?`}
        body="New quotes stop using it, and the version before it is used again if it has not ended. Quotes already made keep their rates. This cannot be undone."
        confirmLabel="Withdraw it"
        confirmLoadingLabel="Saving"
        submitting={busy}
        error={error}
        onClose={() => setAsking(false)}
        onConfirm={() => {
          setBusy(true);
          setError(null);
          void api.withdraw(book.version).then((r) => {
            setBusy(false);
            if (!r.ok) return setError(firmProblem(r));
            setAsking(false);
            again();
          });
        }}
      />
    </>
  );
}
