import type { EstimateLine, Version } from '../../../room-view/types';
import { figure, unitWords } from '../../../room-view/units';
import { money, rateWords } from '../../../room/room-model';
import styles from './rooms.module.css';

/** Boards are counted in metres and mostly bought by the foot: the quantity is shown as its rate reads. */
const PER: Record<string, number> = { 'sq_m sq_ft': 10.76391, 'running_m running_ft': 3.28084 };
function quantity(l: EstimateLine): string {
  if (l.quantity === null) return 'Not known';
  const per = PER[`${l.unit} ${l.rate_unit}`];
  return per ? figure(l.quantity * per, l.rate_unit) : figure(l.quantity, l.unit);
}

const RATE: Record<string, string> = { nos: 'each', pair: 'a pair' };

/** Every line behind the price of one version: how much, at what rate, and where the quantity came from. */
export function CostTab({ version: v }: { version: Version }) {
  const e = v.estimate;
  const pieces = [...new Set(e.lines.map((l) => l.piece))];
  return (
    <section className={styles.cost} aria-label="Cost">
      <div className={styles.total}>
        <p>
          <strong data-testid="cost-total">{money(e.total_paise)}</strong>
          <span>Version {v.n}, GST included</span>
        </p>
        <p className={styles.quiet}>
          {e.rates === 'firm'
            ? 'At your firm’s own rates. Quantities are counted from the plan.'
            : 'At example rates that Tatva made up. Your firm has no rates here yet, so do not quote this price.'}
        </p>
      </div>
      <div className={styles.scroll} tabIndex={0} role="region" aria-label="The lines of the price">
        <table>
          <thead>
            <tr>
              <th scope="col">Item</th>
              <th scope="col">Quantity</th>
              <th scope="col">Rate</th>
              <th scope="col">Amount</th>
            </tr>
          </thead>
          {pieces.map((piece) => (
            <tbody key={piece}>
              <tr>
                <th scope="rowgroup" colSpan={3}>
                  {piece}
                </th>
                <td>{money(e.by_piece.find((b) => b.piece === piece)?.amount_paise ?? 0)}</td>
              </tr>
              {e.lines
                .filter((l) => l.piece === piece)
                .map((l) => (
                  <Line key={l.id} line={l} />
                ))}
            </tbody>
          ))}
          <tfoot>
            <tr>
              <th scope="row" colSpan={3}>
                Before GST
              </th>
              <td>{money(e.subtotal_paise)}</td>
            </tr>
            <tr>
              <th scope="row" colSpan={3}>
                GST at {e.gst_percent}%
              </th>
              <td>{money(e.gst_paise)}</td>
            </tr>
            <tr>
              <th scope="row" colSpan={3}>
                Total
              </th>
              <td>{money(e.total_paise)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <NotIn items={[...e.not_included, ...e.gaps]} />
      <p className={styles.quiet}>
        {rateWords(e)}. An earlier version keeps the price it was made with.
      </p>
    </section>
  );
}

function Line({ line: l }: { line: EstimateLine }) {
  return (
    <tr>
      <td>
        {l.item}
        <span>{l.basis}</span>
      </td>
      <td>{quantity(l)}</td>
      <td>
        {l.rate_paise === null ? 'No rate' : money(l.rate_paise)}
        {l.rate_unit ? <span>{RATE[l.rate_unit] ?? `a ${unitWords(l.rate_unit)}`}</span> : null}
      </td>
      <td>{l.amount_paise === null ? 'Not in the total' : money(l.amount_paise)}</td>
    </tr>
  );
}

/** What the total leaves out, so nobody takes it for the whole price. */
export function NotIn({ items: out }: { items: string[] }) {
  return out.length ? (
    <div className={styles.unread}>
      <h3>Not in this price</h3>
      <ul>
        {out.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
    </div>
  ) : null;
}
