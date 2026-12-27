import type { CostSheet } from '@tatva/contracts';
import type { ClientBrief, Version } from '../../../room-view/types';
import { useCallback } from 'react';
import { RoomPlan } from '../../../room-view/RoomPlan';
import { money, said } from '../../../room/room-model';
import type { ProposalApi } from '../proposal-api';
import { ProposalDeskView } from '../ProposalPage';
import { useFirmRead } from '../use-firm-read';
import { needsOf } from './brief-words';
import { NotIn } from './CostTab';
import styles from './rooms.module.css';

/** What is still open in the brief before a version of the room goes to the client. */
const openInBrief = (brief: ClientBrief) => [
  ...(brief.changed ? ['The brief has changed since this version was designed.'] : []),
  ...brief.ask.map((q) => `Not answered yet: ${q.text}`),
  ...brief.not_used.map((w) => `Tatva did not use these words: ${w}`),
];

/** The proposal inside a client's room: read as the client would, made, and answered on a private link. */
export function ProposalDeskTab({
  api,
  brief,
  onCost,
  ...rest
}: {
  api: ProposalApi;
  brief: ClientBrief;
  write: boolean;
  firm: { id: string; name: string };
  projectId: string;
  onCost: () => void;
}) {
  const { data, wait } = useFirmRead(useCallback(() => api.read(), [api]));
  if (!data) return wait;
  const open = openInBrief(brief);
  return (
    <div className={styles.desk}>
      {open.length ? (
        <section className={styles.before} aria-label="Still open in the brief">
          <h2>Still open in the brief</h2>
          <ul>
            {open.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </section>
      ) : null}
      {/* The room is already on its job, so there is no job to choose. */}
      <ProposalDeskView {...rest} api={api} first={data} jobs={[]} onCost={onCost} />
    </div>
  );
}

/** The version in front as the client would read it, while proposals (`lab_proposal`) are off. */
export function ProposalTab({
  version: v,
  brief,
  firm,
  client,
  cost,
}: {
  version: Version;
  brief: ClientBrief;
  firm: string;
  client: string;
  /** The firm's cost sheet of this version, when it prices item by item. */
  cost?: CostSheet | undefined;
}) {
  const e = cost ?? v.estimate;
  const before = [
    (cost ? cost.example_lines === 0 : v.estimate.rates === 'firm')
      ? ''
      : 'The price stands on example rates. It cannot go to a client before your own rates are in.',
    ...openInBrief(brief),
    ...v.checks.map((c) => said(c.text)),
  ].filter(Boolean);
  return (
    <div className={styles.proposal}>
      <article className={styles.paper} aria-label="The proposal">
        <p className={styles.quiet}>
          {firm} for {client}
        </p>
        <h2>Bedroom, version {v.n}</h2>
        <RoomPlan
          before={v.scene}
          after={v.scene}
          selected=""
          small
          label={`The room from above, version ${v.n}`}
        />
        <h3>What was asked for</h3>
        <ul>
          {needsOf(brief.values).map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
        <h3>Price</h3>
        <dl>
          {e.by_piece.map((b) => (
            <div key={b.piece}>
              <dt>{b.piece}</dt>
              <dd>{money(b.amount_paise)}</dd>
            </div>
          ))}
          <div>
            <dt>GST at {e.gst_percent}%</dt>
            <dd>{money(e.gst_paise)}</dd>
          </div>
          <div>
            <dt>Total</dt>
            <dd data-testid="proposal-total">{money(e.total_paise)}</dd>
          </div>
        </dl>
        <NotIn items={[...e.not_included, ...('gaps' in e ? e.gaps : e.left_out)]} />
      </article>
      <aside className={styles.before} aria-label="Before this goes to the client">
        <h2>Before this goes to {client}</h2>
        {before.length ? (
          <ul>
            {before.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        ) : (
          <p>Nothing is open on this version.</p>
        )}
        <p className={styles.quiet}>
          Nothing is sent from here yet. Your client is not told of any change you make.
        </p>
      </aside>
    </div>
  );
}
