'use client';

import {
  formatInr,
  type ProposalContent,
  type ProposalDifference,
  type ProposalSummary,
} from '@tatva/contracts';
import { RoomPlan } from '@/components/room-view/RoomPlan';
import { topOf, WardrobeFront } from '@/components/room-view/WardrobeFront';
import { dayText } from '@/lib/job-estimate';
import styles from '../quote.module.css';
import cost from './cost.module.css';
import own from './proposal.module.css';

export interface PaperPrice {
  before_gst: string;
  gst: string;
  gst_percent: number;
  /** The rounding of the total to the rupee is inside the GST figure. */
  gst_rounded?: true;
  /** What rounding to the rupee took off or put on, when it did. */
  round_off?: string | undefined;
  total: string;
}

/** What a client reads. The firm's preview and the client's page are this one component. */
export function ProposalPaper({
  content: c,
  price,
  terms,
}: {
  content: ProposalContent;
  price: PaperPrice;
  terms: readonly { title: string; words: string }[];
}) {
  const run = c.plan.cabinet_runs?.find((r) => r.family === 'wardrobe');
  return (
    <div className={own.paper} data-testid="proposal-paper">
      <div className={own.drawings}>
        <figure>
          <RoomPlan
            before={c.plan}
            after={c.plan}
            selected={run?.id ?? ''}
            plain
            label="The room from above, to scale"
          />
          <figcaption className={styles.small}>The room from above</figcaption>
        </figure>
        {run ? (
          <figure>
            <WardrobeFront
              run={run}
              frame={{ width: run.length_mm, top: topOf(run) }}
              label="The wardrobe from the front, to scale"
            />
            <figcaption className={styles.small}>The wardrobe from the front</figcaption>
          </figure>
        ) : null}
      </div>
      <p className={styles.small}>
        Drawn to scale from the plan. These are not pictures of the finished room.
      </p>

      <section aria-labelledby="scope-title" className={styles.tight}>
        <h2 id="scope-title" className="t-title-2">
          What you get
        </h2>
        <table className={`${cost.table} ${own.scope}`}>
          <thead>
            <tr>
              <th scope="col">Piece</th>
              <th scope="col" className={cost.num}>
                Before GST
              </th>
            </tr>
          </thead>
          <tbody>
            {c.pieces.map((p) => (
              <tr key={p.piece}>
                <th scope="row">
                  <strong>{p.piece}</strong>
                  {p.facts.map((f) => (
                    <span key={f}>{f}</span>
                  ))}
                </th>
                <td className={cost.num}>{formatInr(p.amount_paise)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Before GST</th>
              <td className={cost.num}>{price.before_gst}</td>
            </tr>
            <tr>
              <th scope="row">
                GST {price.gst_percent}%
                {price.gst_rounded ? ', with the total rounded to the rupee' : ''}
              </th>
              <td className={cost.num}>{price.gst}</td>
            </tr>
            {price.round_off ? (
              <tr>
                <th scope="row">Rounded to the rupee</th>
                <td className={cost.num}>{price.round_off}</td>
              </tr>
            ) : null}
            <tr>
              <th scope="row">
                <strong>Total</strong>
              </th>
              <td className={cost.num}>
                <strong>{price.total}</strong>
              </td>
            </tr>
          </tfoot>
        </table>
      </section>

      {c.not_included.length + c.left_out.length > 0 ? (
        <section aria-labelledby="without-title" className={styles.tight}>
          <h2 id="without-title" className="t-title-2">
            Not in this price
          </h2>
          <ul className={own.plain}>
            {[...c.not_included, ...c.left_out].map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </section>
      ) : null}

      {terms
        .filter((t) => t.words.trim())
        .map((t) => (
          <section key={t.title} className={styles.tight}>
            <h2 className="t-title-2">{t.title}</h2>
            <p className={own.words}>{t.words}</p>
          </section>
        ))}
    </div>
  );
}

const amount = (paise: number) => formatInr(paise, { decimals: paise % 100 !== 0 });

/** Only what is not the same as in the version that was agreed. */
export function Difference({ of: d }: { of: ProposalDifference }) {
  const by = d.difference.paise;
  return (
    <div className={styles.tight} data-testid="proposal-difference">
      <p>
        <strong>
          {by === 0
            ? 'The price is the same'
            : `${amount(Math.abs(by))} ${by > 0 ? 'more' : 'less'}, GST included`}
        </strong>
        . Version {d.version} was {d.from_total.display}; this is {d.to_total.display}.
      </p>
      {d.changes.length ? (
        <table className={cost.table}>
          <thead>
            <tr>
              <th scope="col">What changes</th>
              <th scope="col">Agreed, version {d.version}</th>
              <th scope="col">Now</th>
            </tr>
          </thead>
          <tbody>
            {d.changes.map((c) => (
              <tr key={c.piece}>
                <th scope="row">{c.piece}</th>
                <Side of={c.from} other={c.to} label={`Agreed, version ${d.version}`} />
                <Side of={c.to} other={c.from} label="Now" />
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {d.same.length ? (
        <p className={styles.muted}>The same as before: {d.same.join(', ')}.</p>
      ) : null}
    </div>
  );
}
type SideOf = ProposalDifference['changes'][number]['from'];
function Side({ of: s, other, label }: { of: SideOf; other: SideOf; label: string }) {
  if (!s) return <td data-label={label}>Not there</td>;
  return (
    <td data-label={label}>
      {formatInr(s.amount_paise)} before GST
      {s.facts
        .filter((f) => !other?.facts.includes(f))
        .map((f) => (
          <span key={f} className={styles.small}>
            {f}
          </span>
        ))}
    </td>
  );
}

/** Everything that was answered on the link, in the words that were typed there. */
export function Answers({
  answers,
  recorded,
}: {
  answers: ProposalSummary['answers'];
  recorded: boolean;
}) {
  return (
    <>
      {recorded && !answers.some((a) => a.kind === 'approved') ? (
        <p>The firm recorded that its client agreed.</p>
      ) : null}
      {answers.map((a) => (
        <p key={a.at} className={own.words}>
          {a.kind === 'approved'
            ? `Agreed on the private link by ${a.name}, ${dayText(a.at)}`
            : `${a.name} asked for a change, ${dayText(a.at)}: “${a.note}”`}
        </p>
      ))}
    </>
  );
}

/** A short form of the fingerprint, to compare two copies by eye. */
export const sealOf = (fingerprint: string) =>
  fingerprint
    .slice(0, 12)
    .toUpperCase()
    .replace(/(.{4})(?=.)/g, '$1 ');
