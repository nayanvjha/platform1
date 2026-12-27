'use client';

import {
  FIRM_FILE_MARK_TEXT,
  FIRM_WORDS as F,
  quoteUnstagedLine,
  QUOTE_WORDS as Q,
  shoppingList,
  agreedOf,
  agreedPreview,
  stageAmountsFor,
  stagesOpen,
  unitWords,
  type QuoteDocument,
} from '@tatva/contracts';
import { Tabs, tabId, tabPanelId } from '@tatva/ui-web/ui/Tabs';
import { useState } from 'react';
import { dayText } from '@/lib/job-estimate';
import table from './estimate.module.css';
import styles from './quote.module.css';

/**
 * INT-05 FR-6 (switch `quotation_studio`): a quote as its professional sent it, on the web. Every
 * figure is the server's own words for it. With `onChoose` the fee options can be chosen; the
 * decision itself stays with the page that holds this view.
 */
export function QuoteView({
  doc,
  name,
  chosen,
  onChoose,
  compareHref,
  mine = false,
}: {
  doc: QuoteDocument;
  name: string;
  chosen: string | null;
  onChoose?: (id: string) => void;
  compareHref?: string | null;
  /** The reader made this quote, so there is nobody to ask for a new version. */
  mine?: boolean;
}) {
  const [tab, setTab] = useState<'quote' | 'shopping'>('quote');
  const late = doc.expired && doc.status === 'sent';
  const option = doc.chosen_fee_option_id ?? chosen;
  const agreed = agreedPreview(doc, chosen);
  const settled = agreedOf(doc);
  return (
    <div className={styles.stack} data-testid="quote-view">
      <div className={styles.summary}>
        <span className={styles.small}>{Q.number(doc.quote_number, doc.version)}</span>
        <p>
          {settled ? Q.agreedTotal : Q.total}{' '}
          <span className={styles.figure}>{(settled?.amount ?? doc.totals.total).display}</span>
        </p>
        {settled ? <p className={styles.muted}>{settled.parts}</p> : null}
        {late ? (
          <p role="status">{mine ? Q.expired : Q.expiredAsk(name)}</p>
        ) : doc.valid_until ? (
          <p>{Q.validUntil(dayText(doc.valid_until))}</p>
        ) : null}
        {doc.business ? <p>{doc.business.business_name}</p> : null}
        {doc.business_note ? <p className={styles.muted}>{doc.business_note}</p> : null}
        {doc.professional_verified === undefined ? null : (
          <p className={styles.muted}>{doc.professional_verified ? Q.verified : Q.notVerified}</p>
        )}
        <p className={styles.muted}>{Q.record}</p>
      </div>
      <Tabs
        label={Q.tabsLabel}
        idPrefix="quote"
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'quote', label: Q.tabs.quote },
          { key: 'shopping', label: Q.tabs.shopping },
        ]}
      />
      <div
        role="tabpanel"
        id={tabPanelId('quote', tab)}
        aria-labelledby={tabId('quote', tab)}
        className={styles.stack}
      >
        {tab === 'shopping' ? (
          <Shopping doc={doc} />
        ) : (
          <>
            <Rooms doc={doc} />
            <Totals doc={doc} />
            <Options doc={doc} chosen={chosen} onChoose={onChoose} />
            {onChoose && agreed ? (
              <p role="status">
                <strong>{Q.toAgree(agreed.amount.display)}</strong> {agreed.parts}
              </p>
            ) : null}
            <Stages doc={doc} optionId={option} />
            {[
              [Q.paymentTerms, doc.payment_terms],
              [Q.terms, doc.terms],
            ].map(([title, words]) =>
              words!.trim() ? (
                <div key={title} className={styles.tight}>
                  <h3 className="t-title-3">{title}</h3>
                  <p className={table.pre}>{words}</p>
                </div>
              ) : null,
            )}
          </>
        )}
      </div>
      {compareHref ? <a href={compareHref}>{Q.compareOpen}</a> : null}
    </div>
  );
}

/** `marks` is what the reader must know of a line; a line that needs a rate shows no price. */
export function Rooms({
  doc,
  marks,
}: {
  doc: QuoteDocument;
  marks?: ReadonlyMap<string, readonly string[]>;
}) {
  return doc.rooms.map((r, i) => {
    const room = r.room ?? Q.noRoom;
    return (
      <div key={`${room}-${i}`} className={table.group}>
        <h3 id={`quote-room-${i}`} className={table.room}>
          {Q.roomTotal(room, r.total.display)}
        </h3>
        <table className={table.table} aria-labelledby={`quote-room-${i}`}>
          <thead>
            <tr>
              <th scope="col">Item</th>
              <th scope="col" className={table.end}>
                Quantity
              </th>
              <th scope="col" className={table.end}>
                Rate
              </th>
              <th scope="col" className={table.end}>
                Amount
              </th>
            </tr>
          </thead>
          <tbody>
            {r.lines.map((l) => {
              const known = marks?.get(l.line_id) ?? [];
              const needed = known.includes(FIRM_FILE_MARK_TEXT.rate_needed);
              return (
                <tr key={l.line_id}>
                  <td>
                    <span className={table.item}>{l.label}</span>
                    <span className={table.caption}>
                      {[
                        l.description,
                        l.discount.paise > 0 ? Q.lineDiscount(l.discount.display) : null,
                        l.tax_rate_percent === null ? null : `${Q.gst} ${l.tax_rate_percent}%`,
                        ...known,
                      ]
                        .filter(Boolean)
                        .join('. ')}
                    </span>
                  </td>
                  <td className={table.end}>
                    {l.quantity} {unitWords(l.unit)}
                  </td>
                  <td className={table.end}>{needed ? '-' : l.rate.display}</td>
                  <td className={table.end}>{needed ? '-' : l.amount.display}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  });
}

export function Totals({ doc }: { doc: QuoteDocument }) {
  const t = doc.totals;
  const rows: [string, string, string?][] = [
    [Q.subtotal, t.subtotal.display],
    ...(t.discount.paise > 0 ? [[Q.discount, t.discount.display] as [string, string]] : []),
    ...doc.tax_rows.map((r): [string, string, string?] => [
      Q.taxRow(r.rate_percent, r.taxable.display),
      r.tax.display,
      r.cgst && r.sgst
        ? Q.cgstSgst(r.cgst.display, r.sgst.display)
        : r.igst
          ? Q.igst(r.igst.display)
          : undefined,
    ]),
    ...(t.round_off.paise !== 0 ? [[Q.roundOff, t.round_off.display] as [string, string]] : []),
    [Q.total, t.total.display],
  ];
  return (
    <div className={styles.tight}>
      <dl className={table.totals}>
        {rows.map(([k, v, split], i) => (
          <div key={k} className={i === rows.length - 1 ? table.total : undefined}>
            <dt>
              {k}
              {split ? <span className={table.caption}>{split}</span> : null}
            </dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {doc.amount_in_words ? <p className={styles.small}>{doc.amount_in_words}</p> : null}
    </div>
  );
}

function Options({
  doc,
  chosen,
  onChoose,
}: {
  doc: QuoteDocument;
  chosen: string | null;
  onChoose?: (id: string) => void;
}) {
  if (doc.fee_options.length === 0) return null;
  const settled = doc.chosen_fee_option_id ?? null;
  return (
    <fieldset className={styles.options}>
      <legend className="t-title-3">{Q.options}</legend>
      {settled ? null : <p className={styles.muted}>{onChoose ? Q.optionsHelp : Q.optionsAdded}</p>}
      {doc.fee_options.map((o) => {
        const words = (
          <span className={styles.tight}>
            <strong>
              {o.title}, {o.total.display}
            </strong>
            <span className={styles.small}>{Q.optionLine(o.fee.display, o.tax.display)}</span>
            {[
              [Q.scope, o.scope],
              [Q.deliverables, o.deliverables],
              [Q.exclusions, o.exclusions],
            ].map(([k, v]) =>
              v!.trim() ? (
                <span key={k} className={styles.small}>
                  {k}: {v}
                </span>
              ) : null,
            )}
            {settled === o.fee_option_id ? (
              <span>{doc.outside_client ? F.optionAgreed : Q.chosen}</span>
            ) : null}
          </span>
        );
        return onChoose ? (
          <label key={o.fee_option_id} className={styles.option}>
            <input
              type="radio"
              name="fee-option"
              value={o.fee_option_id}
              checked={chosen === o.fee_option_id}
              onChange={() => onChoose(o.fee_option_id)}
            />
            {words}
          </label>
        ) : (
          <div key={o.fee_option_id} className={styles.option}>
            {words}
          </div>
        );
      })}
    </fieldset>
  );
}

/** What accepting with this option agrees, shown in the confirmation before it is given. */
export function AgreedAmounts({ doc, optionId }: { doc: QuoteDocument; optionId: string | null }) {
  const agreed = agreedPreview(doc, optionId);
  const rest = quoteUnstagedLine(doc, optionId);
  if (!agreed && !rest) return null;
  return (
    <div className={styles.tight} data-testid="agreed-amounts">
      {agreed ? (
        <p>
          <strong>{Q.toAgree(agreed.amount.display)}</strong> {agreed.parts}
        </p>
      ) : null}
      {agreed && agreed.stages.length > 0 ? (
        <ol className={styles.rows} aria-label={Q.milestones}>
          {agreed.stages.map((m, i) => (
            <li key={`${i}-${m.title}`} className={styles.row}>
              <span>{m.title}</span>
              <span>{m.amount.display}</span>
            </li>
          ))}
        </ol>
      ) : null}
      {rest ? <p>{rest}</p> : null}
      {agreed?.over ? <p role="alert">{Q.stagesOverAccept(agreed.option)}</p> : null}
    </div>
  );
}

function Stages({ doc, optionId }: { doc: QuoteDocument; optionId: string | null }) {
  if (doc.milestones.length === 0) return null;
  const amounts = stageAmountsFor(doc, optionId);
  const rest = quoteUnstagedLine(doc, optionId);
  const option = doc.fee_options.find((o) => o.fee_option_id === optionId);
  return (
    <div className={styles.tight}>
      <h3 className="t-title-3">{Q.milestones}</h3>
      {option ? <p className={styles.muted}>{Q.milestonesFor(option.title)}</p> : null}
      {stagesOpen(doc, optionId) ? <p className={styles.muted}>{Q.stagesDepend}</p> : null}
      <ol className={styles.rows}>
        {doc.milestones.map((m, i) => (
          <li key={`${i}-${m.title}`} className={styles.row}>
            <span>
              {m.title}
              {m.planned_date ? (
                <span className={table.caption}>{dayText(m.planned_date)}</span>
              ) : null}
            </span>
            <span>{amounts[i]}</span>
          </li>
        ))}
      </ol>
      {rest ? <p>{rest}</p> : null}
      <p className={styles.muted}>{Q.milestonesNote}</p>
    </div>
  );
}

function Shopping({ doc }: { doc: QuoteDocument }) {
  const rows = shoppingList(doc);
  return (
    <div className={styles.tight}>
      <p className={styles.muted}>{rows.length === 0 ? Q.shoppingEmpty : Q.shoppingHelp}</p>
      <ul className={styles.rows}>
        {rows.map((r) => (
          <li key={r.key} className={styles.row}>
            <span>
              {r.label}
              <span className={table.caption}>{[r.room, r.detail].filter(Boolean).join('. ')}</span>
            </span>
            <span>{r.quantity}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
