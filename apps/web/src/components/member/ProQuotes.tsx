'use client';

import {
  type ProQuoteList,
  QUOTE_BUILDER_WORDS as B,
  quoteShareText,
  QUOTE_WORDS as Q,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { ErrorPanel } from '@tatva/ui-web/states/ErrorPanel';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { dayText } from '@/lib/job-estimate';
import { signInFor } from '@/lib/member-shell';
import { quoteClient, quotePdf } from './quote-client';
import styles from './quote.module.css';
import spine from './spine.module.css';

/** INT-05 FR-5: the professional's quotes, with what happened to each. */
export function ProQuotes() {
  const [list, setList] = useState<ProQuoteList | null | 'failed'>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    void quoteClient.list().then((r) => {
      if (!live) return;
      if (r.status === 401) return window.location.assign(signInFor('/pro/quotes'));
      setList(r.ok ? r.data : 'failed');
    });
    return () => {
      live = false;
    };
  }, [tick]);
  return (
    <article className={spine.page} aria-labelledby="quotes-title">
      <div className={spine.head}>
        <h1 id="quotes-title" className="t-title-1">
          {B.list}
        </h1>
        <div className={styles.actions}>
          <Link href="/pro/quotes/details" className={buttonClass('secondary')}>
            {B.details}
          </Link>
          <Link href="/pro/quotes/rates" className={buttonClass('secondary')}>
            {B.rates}
          </Link>
        </div>
      </div>
      {list === null ? (
        <p role="status" className={styles.muted}>
          Loading
        </p>
      ) : list === 'failed' ? (
        <ErrorPanel
          onRetry={() => {
            setList(null);
            setTick((n) => n + 1);
          }}
        />
      ) : (
        <>
          {list.items.length === 0 ? <p className={styles.muted}>{B.listEmpty}</p> : null}
          <ul className={styles.rows} data-testid="pro-quotes">
            {list.items.map((q) => (
              <li key={q.job_id} className={styles.row}>
                <span className={styles.tight}>
                  <Link href={`/pro/quotes/${q.job_id}`} className={styles.source}>
                    {q.client_name}, {q.job_title}
                  </Link>
                  <span className={styles.small}>
                    {Q.number(q.quote_number, q.version)}
                    {q.valid_until ? `. ${Q.validUntil(dayText(q.valid_until))}` : ''}
                  </span>
                  {q.status === 'draft' ? null : (
                    <span className={styles.small}>
                      {B.viewed(q.view_count)}
                      {q.last_viewed_at ? `, last on ${dayText(q.last_viewed_at)}` : ''}
                    </span>
                  )}
                  {q.indicated_option && q.status === 'sent' ? (
                    <span className={styles.small}>{B.indicated(q.indicated_option)}</span>
                  ) : null}
                  {q.decline_reason ? (
                    <span className={styles.small}>{B.declined(q.decline_reason)}</span>
                  ) : null}
                </span>
                <span>
                  {q.total.display}. {B.status[q.status]}
                  {q.fee_options ? (
                    <>
                      <br />
                      <span className={styles.small}>{Q.plusFee}</span>
                    </>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
          {list.to_start.length > 0 ? (
            <section className={styles.tight} aria-labelledby="start-title">
              <h2 id="start-title" className="t-title-2">
                {B.start}
              </h2>
              <p className={styles.muted}>{B.startHelp}</p>
              <ul className={styles.rows}>
                {list.to_start.map((j) => (
                  <li key={j.job_id} className={styles.row}>
                    <Link href={`/pro/quotes/${j.job_id}`} className={styles.source}>
                      {j.client_name}, {j.job_title}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </article>
  );
}

/** FR-4: what can be done with a quote that was sent: its link, its words for WhatsApp, its PDF. */
export function QuoteShareActions({
  jobId,
  version,
  quoteNumber,
  business,
  validUntil,
}: {
  jobId: string;
  version: number;
  quoteNumber: string | null;
  business: string;
  validUntil: string | null;
}) {
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null);
  /** One link is made and used again on this page, however often it is copied or shared. */
  const linkOf = async () => {
    if (link) return link;
    const r = await quoteClient.share(jobId, version);
    if (!r.ok) return null;
    // The link opens on the site the professional is on now.
    const made = `${window.location.origin}/shared/quote/${encodeURIComponent(r.data.token)}`;
    setLink(made);
    return made;
  };
  const run = async (work: () => Promise<string | null>) => {
    setBusy(true);
    setSaid(null);
    const text = await work().catch(() => null);
    setBusy(false);
    setSaid(
      text === null
        ? { text: 'That did not go through. Try again.', bad: true }
        : { text, bad: false },
    );
  };
  const words = quoteShareText(quoteNumber, business, validUntil ? dayText(validUntil) : null);
  return (
    <div className={styles.tight}>
      <div className={styles.actions}>
        <button
          type="button"
          className={buttonClass('secondary')}
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const url = await linkOf();
              if (!url) return null;
              await navigator.clipboard.writeText(url);
              return B.copied;
            })
          }
        >
          {B.copyLink}
        </button>
        <button
          type="button"
          className={buttonClass('secondary')}
          disabled={busy}
          onClick={() => {
            // Opened by the press itself, so the browser does not stop it as a pop-up.
            const tab = window.open('', '_blank');
            void run(async () => {
              const url = await linkOf();
              if (!url) {
                tab?.close();
                return null;
              }
              const to = `https://wa.me/?text=${encodeURIComponent(`${words} ${url}`)}`;
              if (tab) {
                tab.opener = null;
                tab.location.href = to;
              } else window.location.assign(to);
              return '';
            });
          }}
        >
          {B.whatsapp}
        </button>
        <QuotePdfButton jobId={jobId} version={version} />
      </div>
      {link ? <p className={styles.small}>{link}</p> : null}
      {said?.text ? <p role={said.bad ? 'alert' : 'status'}>{said.text}</p> : null}
    </div>
  );
}

/** The PDF is made in the background, so the button waits and then opens it. */
export function QuotePdfButton({ jobId, version }: { jobId: string; version: number }) {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const [url, setUrl] = useState<string | null>(null);
  if (url)
    return (
      <a href={url} className={buttonClass('secondary')} target="_blank" rel="noopener noreferrer">
        Open the PDF
      </a>
    );
  return (
    <>
      <button
        type="button"
        className={buttonClass('secondary')}
        disabled={state === 'busy'}
        onClick={() => {
          setState('busy');
          void quotePdf(jobId, version).then((u) => {
            setUrl(u);
            setState(u ? 'idle' : 'failed');
          });
        }}
      >
        {state === 'busy' ? 'Making the PDF' : B.pdf}
      </button>
      {state === 'failed' ? <span role="alert">The PDF could not be made. Try again.</span> : null}
    </>
  );
}
