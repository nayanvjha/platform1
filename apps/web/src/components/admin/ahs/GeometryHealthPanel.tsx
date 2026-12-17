import type { AdminGeometryHealth } from '@tatva/contracts';
import styles from '@/components/admin/console.module.css';

const ms = (v: number | null) =>
  v === null ? 'None yet' : v < 10_000 ? `${v} ms` : `${Math.round(v / 1000)} s`;
const pct = (v: number | null) => (v === null ? 'None yet' : `${Math.round(v * 1000) / 10}%`);
const rupees = (paise: number) => `Rs ${Math.round(paise / 100).toLocaleString('en-IN')}`;

/**
 * AHS-P11.3: the AHS health read on the Queues page (`GET /admin/ops/geometry`), read only.
 * Geometry previews by status for the last hour and day, the timeouts and the failure rate, p95
 * times, error codes and executor versions, Tatva AI furniture part proposals this month and the
 * Tatva AI envelope used. Counts only; what to do about each is in docs/runbooks/geometry-executor.md.
 */
export function GeometryHealthPanel({ data }: { data: AdminGeometryHealth }) {
  const env = data.envelope;
  return (
    <section aria-labelledby="ahs-health" data-testid="ahs-health">
      <h2 id="ahs-health">Geometry previews and Tatva AI parts</h2>
      <table className={styles.table}>
        <caption className={styles.srOnly}>Geometry preview jobs by status</caption>
        <thead>
          <tr>
            <th scope="col">Window</th>
            <th scope="col">Waiting</th>
            <th scope="col">Running</th>
            <th scope="col">Done</th>
            <th scope="col">Failed</th>
            <th scope="col">Timed out</th>
            <th scope="col">Failure rate</th>
            <th scope="col">Slowest 5% took</th>
            <th scope="col">Slowest 5% waited</th>
          </tr>
        </thead>
        <tbody>
          {data.windows.map((w) => (
            <tr key={w.window}>
              <th scope="row">{w.window === '1h' ? 'Last hour' : 'Last day'}</th>
              <td>{w.queued}</td>
              <td>{w.running}</td>
              <td>{w.done}</td>
              <td>{w.failed}</td>
              <td>{w.timed_out}</td>
              <td>{pct(w.failure_rate)}</td>
              <td>{ms(w.p95_wall_ms)}</td>
              <td>{ms(w.p95_queue_wait_ms)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        {data.error_codes_24h.length
          ? `Errors in the last day: ${data.error_codes_24h.map((c) => `${c.error_code} ${c.n}`).join(', ')}.`
          : 'No geometry errors in the last day.'}{' '}
        {data.executors_24h.length
          ? `Engines used: ${data.executors_24h
              .map((e) => `${e.executor_id} ${e.executor_version} (${e.runs})`)
              .join(', ')}.`
          : ''}
      </p>
      <p>
        {`Tatva AI part proposals this month: ${data.part_model_month.runs} runs, ${data.part_model_month.failed} failed, ${data.part_model_month.repair_events} automatic repairs.`}
      </p>
      <p>
        {env.envelope_paise === null
          ? `Tatva AI spend this month: ${rupees(env.spent_paise)} spent, ${rupees(env.reserved_paise)} held. No monthly limit is set.`
          : `Tatva AI spend this month: ${rupees(env.spent_paise + env.reserved_paise)} of ${rupees(env.envelope_paise)} (${pct(env.used_ratio)}), estimates, not invoices.`}
      </p>
    </section>
  );
}
