'use client';

import {
  FIRM_WORDS as F,
  QUOTE_BUILDER_WORDS as B,
  QUOTE_WORDS as Q,
  type ProposalView,
  type QuoteDocument,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { ErrorPanel } from '@tatva/ui-web/states/ErrorPanel';
import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { proposalLink } from './firm/proposal-api';
import { quoteClient } from './quote-client';
import { QuoteView } from './QuoteView';
import styles from './quote.module.css';

const ClientProposal = dynamic(() => import('./ClientProposal').then((m) => m.ClientProposal));

/**
 * The link of a proposal opens the plan, the scope and the price as one thing; every other
 * link opens its quote as before.
 */
export function LinkedQuote({ token }: { token: string }) {
  const [view, setView] = useState<ProposalView | null | 'none' | 'failed'>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    void proposalLink(token)
      .read()
      .then((r) => live && setView(r.ok ? r.data : r.status === 404 ? 'none' : 'failed'));
    return () => {
      live = false;
    };
  }, [token, tick]);
  if (view === null)
    return (
      <p role="status" className={styles.muted}>
        Loading
      </p>
    );
  if (view === 'none') return <PublicQuote token={token} />;
  if (view === 'failed')
    return (
      <ErrorPanel
        onRetry={() => {
          setView(null);
          setTick((n) => n + 1);
        }}
      />
    );
  return <ClientProposal first={view} link={proposalLink(token)} />;
}

/**
 * INT-05: a quote opened from its link, with no account. The reader may say which option they are
 * leaning to; accepting needs the signed-in homeowner of the job.
 */
export function PublicQuote({ token }: { token: string }) {
  const [doc, setDoc] = useState<QuoteDocument | null | 'gone' | 'failed'>(null);
  const [tick, setTick] = useState(0);
  const [option, setOption] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'sent' | 'failed'>('idle');
  useEffect(() => {
    let live = true;
    void quoteClient
      .link(token)
      .then((r) => live && setDoc(r.ok ? r.data : r.status === 404 ? 'gone' : 'failed'));
    return () => {
      live = false;
    };
  }, [token, tick]);
  if (doc === null)
    return (
      <p role="status" className={styles.muted}>
        Loading
      </p>
    );
  if (doc === 'gone') return <h1 className="t-title-2">{B.linkGone}</h1>;
  if (doc === 'failed')
    return (
      <ErrorPanel
        onRetry={() => {
          setDoc(null);
          setTick((n) => n + 1);
        }}
      />
    );
  const open = doc.status === 'sent' && !doc.expired;
  // An outside client answers the firm itself; nothing they press here would reach it.
  const outside = doc.outside_client === true;
  const choose = open && !outside && doc.fee_options.length > 0;
  return (
    <article className={styles.stack} aria-labelledby="link-title">
      <h1 id="link-title" className="t-title-1">
        {Q.tabs.quote} {doc.quote_number ?? ''}
      </h1>
      <QuoteView
        doc={doc}
        name={doc.business?.business_name ?? 'the professional'}
        chosen={option}
        onChoose={
          choose
            ? (id) => {
                setOption(id);
                setState('idle');
              }
            : undefined
        }
      />
      {choose ? (
        <div className={styles.tight}>
          <button
            type="button"
            className={buttonClass('secondary')}
            disabled={option === null || state === 'busy' || state === 'sent'}
            onClick={() => {
              setState('busy');
              void quoteClient
                .indicate(token, option!)
                .then((r) => setState(r.ok ? 'sent' : 'failed'));
            }}
          >
            {B.linkChoose}
          </button>
          {state === 'sent' ? <p role="status">{B.linkChosen}</p> : null}
          {state === 'failed' ? <p role="alert">That did not go through. Try again.</p> : null}
        </div>
      ) : null}
      {open ? (
        <p>{outside ? F.linkAnswer(doc.business?.business_name ?? null) : B.linkAccept}</p>
      ) : null}
    </article>
  );
}
