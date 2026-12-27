'use client';

import type { ProposalAnswerBody, ProposalView } from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { Field, TextAreaField } from '@tatva/ui-web/ui/Field';
import { Banner } from '@tatva/ui-web/ui/Status';
import { useState } from 'react';
import { dayText } from '@/lib/job-estimate';
import { answerProblem, type ProposalLink } from './firm/proposal-api';
import own from './firm/proposal.module.css';
import { Answers, Difference, ProposalPaper, sealOf } from './firm/ProposalPaper';
import styles from './quote.module.css';

/** A proposal opened from its private link. A yes is to exactly the version on the page. */
export function ClientProposal({ first, link }: { first: ProposalView; link: ProposalLink }) {
  const [view, setView] = useState(first);
  const { document: doc, content, state } = view;
  const firm = doc.business?.business_name ?? 'the firm';
  const tax = doc.tax_rows[0]?.rate_percent ?? 0;
  return (
    <article className={own.client} aria-labelledby="proposal-title">
      <header className={styles.tight}>
        <p className={styles.muted}>
          Proposal {doc.quote_number ?? ''} from {firm}, version {doc.version}
        </p>
        <h1 id="proposal-title" className="t-title-1">
          {content.title}
        </h1>
        <p>
          <span className={styles.figure}>{doc.totals.total.display}</span>
          {tax ? `, ${tax}% GST included` : ''}
          {doc.valid_until ? `. Valid until ${dayText(doc.valid_until)}.` : '.'}
        </p>
        {doc.business?.address ? (
          <p className={styles.small}>
            {doc.business.address}
            {doc.business.gstin ? `. GSTIN ${doc.business.gstin}` : ''}
          </p>
        ) : null}
      </header>

      <State view={view} firm={firm} />
      {view.since_agreed && state !== 'replaced' ? (
        <section className={styles.summary} aria-labelledby="since-title">
          <h2 id="since-title" className="t-title-2">
            {state === 'agreed'
              ? `What changed from version ${view.since_agreed.version}`
              : `Only this is different from version ${view.since_agreed.version}, which was agreed`}
          </h2>
          <Difference of={view.since_agreed} />
        </section>
      ) : null}

      <ProposalPaper
        content={content}
        price={{
          before_gst: doc.totals.subtotal.display,
          gst: doc.totals.tax.display,
          gst_percent: tax,
          round_off: doc.totals.round_off.paise ? doc.totals.round_off.display : undefined,
          total: doc.totals.total.display,
        }}
        terms={[
          { title: 'Payment', words: doc.payment_terms },
          { title: 'How to pay', words: doc.payment_instructions },
          { title: 'Terms', words: doc.terms },
        ]}
      />

      <Answer key={state} view={view} firm={firm} link={link} onDone={setView} />
      <footer className={styles.tight}>
        <p className={styles.small}>
          Fingerprint {sealOf(view.fingerprint)}. If a plan, a piece or a price of this version were
          changed, this would no longer match and nobody could agree to it.
        </p>
        <div className={own.screen}>
          <button type="button" className={buttonClass('tertiary')} onClick={() => window.print()}>
            Print or save as PDF
          </button>
        </div>
      </footer>
    </article>
  );
}

function State({ view, firm }: { view: ProposalView; firm: string }) {
  switch (view.state) {
    case 'agreed':
      return (
        <section className={styles.summary} aria-label="Agreed" data-testid="proposal-agreed">
          <p>
            <strong>Version {view.document.version} is agreed</strong>
          </p>
          <Answers answers={view.answers} recorded={view.recorded_by_firm} />
        </section>
      );
    case 'expired':
      return (
        <Banner
          tone="warning"
          title="The last day of this proposal has passed"
          message={`You can read it. To go ahead, ask ${firm} for a new one.`}
        />
      );
    case 'replaced':
      return (
        <Banner
          tone="warning"
          title="There is a newer version"
          message={`This one stays here to read. Ask ${firm} for the link of the new one.`}
        />
      );
    case 'broken':
      return (
        <Banner
          tone="danger"
          title="Do not rely on this page"
          message={`It no longer matches what ${firm} made. Nobody can agree to it. Speak to ${firm}.`}
        />
      );
    case 'open':
      return view.answers.length ? (
        <section className={styles.summary} aria-label="Changes asked for">
          <Answers answers={view.answers} recorded={false} />
          <p className={styles.muted}>
            {firm} reads this on their page. A change comes to you as a new version.
          </p>
        </section>
      ) : null;
  }
}

function Answer({
  view,
  firm,
  link,
  onDone,
}: {
  view: ProposalView;
  firm: string;
  link: ProposalLink;
  onDone: (v: ProposalView) => void;
}) {
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [asking, setAsking] = useState(false);
  const [wrong, setWrong] = useState<{ name?: string; note?: string }>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const { state, fingerprint } = view;
  if (state === 'replaced' || state === 'broken') return null;
  const open = state === 'open';
  const send = async (kind: ProposalAnswerBody['kind']) => {
    const missing = {
      ...(name.trim() ? {} : { name: 'Type your name.' }),
      ...(kind === 'change' && !note.trim() ? { note: 'Say what you would like changed.' } : {}),
    };
    setWrong(missing);
    setError(null);
    if (Object.keys(missing).length) return;
    setBusy(true);
    const r = await link.answer(
      kind === 'approved'
        ? { kind, name, fingerprint, total_paise: view.document.totals.total.paise }
        : { kind, name, fingerprint, note },
    );
    setBusy(false);
    if (r.ok) {
      if (kind === 'change') {
        setAsking(false);
        setNote('');
        setSaid(`${firm} can now read what you asked for.`);
      }
      onDone(r.data);
      return;
    }
    setError(answerProblem(r));
    const now = await link.read();
    if (now.ok) onDone(now.data);
  };
  const ask = asking || !open;
  return (
    <section className={`${own.answer} ${own.screen}`} aria-labelledby="answer-title">
      <h2 id="answer-title" className="t-title-2">
        {open ? 'Your answer' : 'Would you like something changed?'}
      </h2>
      {open ? (
        <p>
          Your yes is for exactly this version: this plan, these pieces, this price. If anything
          changes later, {firm} has to ask you again.
        </p>
      ) : null}
      <Field
        label="Your name"
        autoComplete="name"
        maxLength={80}
        value={name}
        error={wrong.name}
        helper="Kept with your answer. Tatva does not check who you are."
        onChange={(e) => {
          setName(e.target.value);
          setWrong({});
        }}
      />
      {ask ? (
        <TextAreaField
          label="What would you like changed?"
          rows={4}
          maxLength={1000}
          value={note}
          error={wrong.note}
          onChange={(e) => {
            setNote(e.target.value);
            setWrong({});
          }}
        />
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      <p role="status" className={said ? undefined : 'visually-hidden'}>
        {said}
      </p>
      <div className={styles.actions}>
        {open ? (
          <button
            type="button"
            className={buttonClass('primary')}
            disabled={busy}
            onClick={() => void send('approved')}
          >
            Agree to version {view.document.version}, {view.document.totals.total.display}
          </button>
        ) : null}
        {ask ? (
          <button
            type="button"
            className={buttonClass('secondary')}
            disabled={busy}
            onClick={() => void send('change')}
          >
            Send what I want changed
          </button>
        ) : (
          <button
            type="button"
            className={buttonClass('tertiary')}
            disabled={busy}
            onClick={() => setAsking(true)}
          >
            Ask for a change
          </button>
        )}
      </div>
    </section>
  );
}
