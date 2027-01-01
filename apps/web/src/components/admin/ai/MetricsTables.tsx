import type {
  AdminAiEnvelope,
  AdminAiFeedback,
  AdminAiMetrics,
  AiFeedback,
} from '@tatva/contracts';
import { DataTable } from '@/components/ui/DataTable';
import { envelopeText, msText, paiseText, percentText } from '@/lib/ai-admin-model';
import { shortDate } from '@/lib/admin-list';
import { dateTime } from '@/lib/operations';
import { CAPABILITY_LABEL, NOT_RECORDED } from '@/lib/ai-model';
import aiStyles from './ai.module.css';

type Latency = AdminAiMetrics['latency'][number];
type Failure = AdminAiMetrics['failures'][number];
type Day = AdminAiMetrics['runs_per_day'][number];

function Facts({ label, rows }: { label: string; rows: { label: string; value: string }[] }) {
  return (
    <section aria-label={label} className={aiStyles.facts}>
      <h2 className="t-title-3">{label}</h2>
      <dl className={aiStyles.provenance}>
        {rows.map((r) => (
          <div key={r.label} className={aiStyles.fact}>
            <dt>{r.label}</dt>
            <dd>{r.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/**
 * ARD 13 AI metrics (prompt 13 E "Observability" 4): tables only (the console has no chart
 * pattern). Every figure is computed by the API from `ai_runs`, `ai_run_events` and
 * `ai_run_outputs` at `computed_at`; none is entered by hand.
 */
export function MetricsTables({ m }: { m: AdminAiMetrics }) {
  return (
    <>
      <p className="t-small">
        From {shortDate(m.from)} to {shortDate(m.to)}, computed {dateTime(m.computed_at)}.
      </p>
      <Facts
        label="Totals"
        rows={[
          { label: 'Runs', value: String(m.totals.runs) },
          { label: 'Failed', value: String(m.totals.failed) },
          { label: 'Failure rate', value: percentText(m.totals.failure_rate) },
          { label: 'Retried', value: String(m.totals.retried) },
          { label: 'Retry rate', value: percentText(m.totals.retry_rate) },
        ]}
      />
      <DataTable
        caption="Latency by feature and provider"
        columns={[
          { key: 'cap', label: 'Feature', render: (r: Latency) => CAPABILITY_LABEL[r.capability] },
          { key: 'prov', label: 'Provider', render: (r: Latency) => r.provider ?? NOT_RECORDED },
          { key: 'runs', label: 'Runs', align: 'end', render: (r: Latency) => String(r.runs) },
          { key: 'p50', label: 'p50', align: 'end', render: (r: Latency) => msText(r.p50_ms) },
          { key: 'p95', label: 'p95', align: 'end', render: (r: Latency) => msText(r.p95_ms) },
        ]}
        rows={m.latency}
        rowKey={(r) => `${r.capability}:${r.provider ?? ''}`}
        empty={{ kind: 'cleared', title: 'No finished runs in this window.' }}
      />
      <DataTable
        caption="Failures by error code"
        columns={[
          { key: 'code', label: 'Error code', render: (r: Failure) => r.error_code },
          { key: 'runs', label: 'Runs', align: 'end', render: (r: Failure) => String(r.runs) },
          {
            key: 'share',
            label: 'Share of runs',
            align: 'end',
            render: (r: Failure) => percentText(r.share),
          },
        ]}
        rows={m.failures}
        rowKey={(r) => r.error_code}
        empty={{ kind: 'cleared', title: 'No failed runs in this window.' }}
      />
      <DataTable
        caption="Runs per day"
        columns={[
          { key: 'day', label: 'Day', render: (r: Day) => shortDate(r.day) },
          { key: 'runs', label: 'Runs', align: 'end', render: (r: Day) => String(r.runs) },
        ]}
        rows={m.runs_per_day}
        rowKey={(r) => r.day}
        empty={{ kind: 'cleared', title: 'No runs in this window.' }}
      />
      <Facts
        label="Images"
        rows={[
          { label: 'Image run cost', value: paiseText(m.images.image_cost_paise) },
          { label: 'Image outputs', value: String(m.images.outputs) },
          { label: 'Accepted images', value: String(m.images.accepted) },
          { label: 'Cost per accepted image', value: paiseText(m.images.cost_per_accepted_paise) },
        ]}
      />
      <p className="t-small">{m.images.definition}</p>
      <Facts label="Monthly cap" rows={[{ label: 'Used', value: envelopeText(m.envelope) }]} />
    </>
  );
}

const FEEDBACK_WORDS: Record<AiFeedback, string> = {
  liked: 'Liked',
  wrong_room: 'It is not my room',
  changed_structure: 'Layout changed',
  wrong_style: 'Style not right',
  // Older apps sent this value as "Not good enough".
  low_quality: 'Looks fake or not good enough',
  other: 'Other',
};

/**
 * AI-11 (FR-7, AI-Q11): members' thumbs over the last 7 days, from `GET /admin/ai/feedback`. The rate
 * always comes with its count, and with no answers there is no rate.
 */
export function FeedbackFacts({ f }: { f: AdminAiFeedback }) {
  const n = f.up + f.down;
  const target = `${Math.round(f.target_rate * 100)}%`;
  return (
    <Facts
      label={`Thumbs up, last ${f.days} days`}
      rows={[
        {
          label: 'Thumbs-up rate',
          value:
            f.up_rate === null || n === 0
              ? 'No ratings yet'
              : `${percentText(f.up_rate)} (${f.up} of ${n} ratings)`,
        },
        {
          label: 'Target',
          value:
            f.up_rate === null || n === 0
              ? `At least ${target}`
              : `At least ${target}: ${f.up_rate >= f.target_rate ? 'met' : 'not met'}`,
        },
        ...f.reasons.map((r) => ({ label: FEEDBACK_WORDS[r.reason], value: String(r.count) })),
      ]}
    />
  );
}

/**
 * AI-10 (FR-6, FR-10, SCR-83): the spend guard from `GET /admin/ai/envelope`. Spend counts every
 * reservation in flight, the figure the envelope check reads. The alert and pause lines are words,
 * never colour alone.
 */
export function EnvelopeFacts({ e }: { e: AdminAiEnvelope }) {
  const cap = e.envelope_paise ?? null;
  const state = e.paused
    ? 'Paused: the monthly cap is reached, Tatva AI is resting'
    : e.alert
      ? `Alert: spend has passed ${e.alert_pct}% of the monthly cap`
      : cap === null
        ? 'No monthly cap set'
        : `Under ${e.alert_pct}% of the monthly cap`;
  const d = e.last_30_days;
  return (
    <Facts
      label="Spend guard"
      rows={[
        { label: 'State', value: state },
        {
          label: `Spend since ${shortDate(e.month_start)}`,
          value:
            cap === null
              ? paiseText(e.spend_paise)
              : `${paiseText(e.spend_paise)} of ${paiseText(cap)}`,
        },
        {
          label: 'Most one picture may cost',
          value: e.run_ceiling_paise === null ? 'No ceiling set' : paiseText(e.run_ceiling_paise),
        },
        { label: 'Runs, last 30 days', value: String(d.runs) },
        { label: 'Failed, last 30 days', value: String(d.failed) },
        { label: 'Uses given back, last 30 days', value: String(d.refunds) },
        { label: 'Cost per run, last 30 days', value: paiseText(d.cost_per_run_paise) },
      ]}
    />
  );
}
