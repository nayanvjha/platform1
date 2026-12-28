import { Inject, Injectable } from '@nestjs/common';
import {
  ACCEPTED_IMAGE_DEFINITION,
  AI_ENVELOPE_ALERT_PCT_DEFAULT,
  AI_FEEDBACK_TARGET_RATE,
  type AdminAiCredits,
  type AdminAiFeedback,
  type AiFeedback,
  type AdminAiEnvelope,
  type AdminAiMetrics,
  type AdminAiMetricsQuery,
  type AiCapability,
} from '@tatva/contracts';
import { readAiCredits, type DbHandle } from '@tatva/db';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import { AiGatewayService } from './gateway.service';
import { pgArray } from './sql-values';

/**
 * ARD 13 staff AI metrics (D-ARD-20), computed from `ai_runs`, `ai_run_events` and `ai_run_outputs`
 * on every request; nothing is stored or entered by hand. Definitions (one place, also in the
 * decision register):
 *
 * - Window: `from` 00:00 UTC to the end of `to` (inclusive), by `ai_runs.created_at`. Default: the
 *   last 30 days up to today. At most 366 days.
 * - Latency: `percentile_cont(0.5)` and `(0.95)` of `ai_runs.latency_ms` per capability and provider,
 *   over runs in the window that recorded a latency.
 * - Failure rate: runs with status `failed` divided by runs that ended (`done`, `failed`,
 *   `blocked_policy`, `unclear_photo`). `cancelled` is a member choice and `blocked_policy` and
 *   `unclear_photo` are answers, not failures; active runs have not ended.
 * - Failures by error code: the failed runs grouped by `error_code` (`unknown` when none), each with
 *   its share of the failed runs.
 * - Retry rate: runs with `attempt > 1` divided by runs that started (`attempt >= 1`).
 * - Runs per day: runs created per UTC day in the window.
 * - Image cost: sum of `cost_paise` of `room_redesign` and `room_edit` runs in the window.
 * - Accepted image (ACCEPTED_IMAGE_DEFINITION): an output with a file of such a run that was kept,
 *   or whose version (`redesign_versions.file_id = ai_run_outputs.file_id`) is a project's current
 *   version, the base of an edit (`workspace_edits.base_version_id` or `ai_runs.base_version_id`),
 *   or exported (`redesign_exports.version_id`). Cost per accepted image is image cost divided by
 *   accepted outputs, null when none.
 * - Envelope: the gateway's month spend (`AiGatewayService.monthSpend`: this month's run cost,
 *   in-flight reservations and eval runs) and `ai.envelope_paise_month`.
 */
function window(q: AdminAiMetricsQuery, now: Date): { from: string; to: string } {
  const today = now.toISOString().slice(0, 10);
  const to = q.to ?? today;
  const from =
    q.from ?? new Date(Date.parse(`${to}T00:00:00Z`) - 29 * 86_400_000).toISOString().slice(0, 10);
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;
  if (days < 0 || days > 365)
    throw new ApiError('VALIDATION_FAILED', { fields: { from: 'window' } });
  return { from, to };
}

const rate = (num: number, den: number) => (den > 0 ? num / den : null);
const numOrNull = (v: unknown) => (v === null || v === undefined ? null : Number(v));

interface CreditRow {
  account: string;
  capability: string;
  model_id: string;
  user_id: string | null;
  project: string | null;
  calls: number;
  pictures: number;
  cost: string;
  held: string;
}
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

@Injectable()
export class AiMetricsService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    private readonly settings: SettingsService,
    private readonly gateway: AiGatewayService,
  ) {}

  async metrics(q: AdminAiMetricsQuery, now = new Date()): Promise<AdminAiMetrics> {
    const { from, to } = window(q, now);
    const sql = this.db.sql;
    const start = `${from}T00:00:00Z`;
    const end = new Date(Date.parse(`${to}T00:00:00Z`) + 86_400_000).toISOString();
    const scope = sql`r.created_at >= ${start}::timestamptz AND r.created_at < ${end}::timestamptz
      ${q.capability ? sql`AND r.capability = ${q.capability}::ai_capability` : sql``}
      ${q.provider ? sql`AND r.provider = ${q.provider}` : sql``}`;

    const [totals] = await sql<Record<string, string>[]>`
      SELECT count(*)::int AS runs,
             count(*) FILTER (WHERE r.status = 'failed')::int AS failed,
             count(*) FILTER (WHERE r.status IN ('done', 'failed', 'blocked_policy', 'unclear_photo'))::int AS ended,
             count(*) FILTER (WHERE r.attempt > 1)::int AS retried,
             count(*) FILTER (WHERE r.attempt >= 1)::int AS started
        FROM ai_runs r WHERE ${scope}`;
    const latency = await sql<Record<string, unknown>[]>`
      SELECT r.capability::text AS capability, r.provider, count(*)::int AS runs,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY r.latency_ms) AS p50,
             percentile_cont(0.95) WITHIN GROUP (ORDER BY r.latency_ms) AS p95
        FROM ai_runs r WHERE ${scope} AND r.latency_ms IS NOT NULL
       GROUP BY r.capability, r.provider ORDER BY r.capability, r.provider NULLS FIRST`;
    const failures = await sql<{ code: string; runs: number }[]>`
      SELECT coalesce(r.error_code, 'unknown') AS code, count(*)::int AS runs
        FROM ai_runs r WHERE ${scope} AND r.status = 'failed'
       GROUP BY 1 ORDER BY 2 DESC, 1`;
    const perDay = await sql<{ day: string; runs: number }[]>`
      SELECT to_char(date_trunc('day', r.created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day, count(*)::int AS runs
        FROM ai_runs r WHERE ${scope} GROUP BY 1 ORDER BY 1`;
    const imageScope = sql`${scope} AND r.capability IN ('room_redesign', 'room_edit')`;
    const [images] = await sql<Record<string, string>[]>`
      SELECT (SELECT coalesce(sum(r.cost_paise), 0)::bigint FROM ai_runs r WHERE ${imageScope}) AS cost,
             count(o.id)::int AS outputs,
             count(o.id) FILTER (WHERE o.kept OR EXISTS (
               SELECT 1 FROM redesign_versions v
                WHERE v.file_id = o.file_id
                  AND (EXISTS (SELECT 1 FROM design_projects p WHERE p.current_redesign_version_id = v.id)
                    OR EXISTS (SELECT 1 FROM workspace_edits e WHERE e.base_version_id = v.id)
                    OR EXISTS (SELECT 1 FROM ai_runs b WHERE b.base_version_id = v.id)
                    OR EXISTS (SELECT 1 FROM redesign_exports x WHERE x.version_id = v.id
                                         AND x.kind <> 'spec_pdf'))))::int AS accepted
        FROM ai_runs r JOIN ai_run_outputs o ON o.run_id = r.id AND o.file_id IS NOT NULL
       WHERE ${imageScope}`;
    const [spend, envelope] = await Promise.all([
      this.gateway.monthSpend(now),
      this.settings.getOptional(SETTING.aiEnvelope.key, SETTING.aiEnvelope.schema),
    ]);

    const failed = Number(totals?.failed ?? 0);
    const accepted = Number(images?.accepted ?? 0);
    const cost = Number(images?.cost ?? 0);
    return {
      from,
      to,
      computed_at: now.toISOString(),
      totals: {
        runs: Number(totals?.runs ?? 0),
        failed,
        failure_rate: rate(failed, Number(totals?.ended ?? 0)),
        retried: Number(totals?.retried ?? 0),
        retry_rate: rate(Number(totals?.retried ?? 0), Number(totals?.started ?? 0)),
      },
      latency: latency.map((l) => ({
        capability: l.capability as AiCapability,
        provider: (l.provider as string | null) ?? null,
        runs: Number(l.runs),
        p50_ms: numOrNull(l.p50),
        p95_ms: numOrNull(l.p95),
      })),
      failures: failures.map((f) => ({
        error_code: f.code,
        runs: Number(f.runs),
        share: failed > 0 ? Number(f.runs) / failed : 0,
      })),
      runs_per_day: perDay.map((d) => ({ day: d.day, runs: Number(d.runs) })),
      images: {
        image_cost_paise: cost,
        outputs: Number(images?.outputs ?? 0),
        accepted,
        cost_per_accepted_paise: accepted > 0 ? cost / accepted : null,
        definition: ACCEPTED_IMAGE_DEFINITION,
      },
      envelope: { month_spend_paise: Math.round(spend), envelope_paise_month: envelope ?? null },
    };
  }

  /**
   * AI-10 (FR-6, FR-10): the month's spend (recorded cost plus reservations in flight, the figure
   * the envelope check reads) against the envelope and the alert threshold, and the last 30 days of
   * runs, failures, refunds and cost per run. Figures only: no prompt, photo or member id.
   */
  async envelope(now = new Date()): Promise<AdminAiEnvelope> {
    const sql = this.db.sql;
    const since = new Date(now.getTime() - 30 * 86_400_000).toISOString();
    const [spend, envelope, alertPct, ceiling, kill, rows] = await Promise.all([
      this.gateway.monthSpend(now),
      this.settings.getOptional(SETTING.aiEnvelope.key, SETTING.aiEnvelope.schema),
      this.settings.getOptional(SETTING.aiEnvelopeAlertPct.key, SETTING.aiEnvelopeAlertPct.schema),
      this.settings.getOptional(SETTING.aiRunCeiling.key, SETTING.aiRunCeiling.schema),
      this.settings.get(SETTING.aiKillSwitch.key, SETTING.aiKillSwitch.schema),
      sql<{ capability: string; runs: number; failed: number; refunds: number; cost: string }[]>`
        SELECT capability::text AS capability, count(*)::int AS runs,
               count(*) FILTER (WHERE status = 'failed')::int AS failed,
               count(*) FILTER (WHERE output->>'usage_returned' = 'true'
                                   OR progress->>'use_returned' = 'true')::int AS refunds,
               coalesce(sum(cost_paise), 0)::text AS cost
          FROM ai_runs WHERE created_at >= ${since}::timestamptz
         GROUP BY capability ORDER BY capability`,
    ]);
    const pct = alertPct ?? AI_ENVELOPE_ALERT_PCT_DEFAULT;
    const spent = Math.max(0, Math.round(spend));
    const runs = rows.reduce((n, r) => n + Number(r.runs), 0);
    const cost = rows.reduce((n, r) => n + Number(r.cost), 0);
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    return {
      computed_at: now.toISOString(),
      month_start: monthStart.toISOString().slice(0, 10),
      spend_paise: spent,
      envelope_paise: envelope ?? null,
      alert_pct: pct,
      alert: envelope !== undefined && spent * 100 >= envelope * pct,
      paused: kill || (envelope !== undefined && spent >= envelope),
      run_ceiling_paise: ceiling ?? null,
      last_30_days: {
        runs,
        failed: rows.reduce((n, r) => n + Number(r.failed), 0),
        refunds: rows.reduce((n, r) => n + Number(r.refunds), 0),
        cost_paise: Math.round(cost),
        cost_per_run_paise: runs > 0 ? Math.round(cost / runs) : null,
        per_capability: rows.map((r) => ({
          capability: r.capability as AiCapability,
          runs: Number(r.runs),
          cost_paise: Math.round(Number(r.cost)),
        })),
      },
    };
  }

  /** Each credit of `ai.credits` and what it went on, from the row that every paid call leaves. */
  async credits(now = new Date()): Promise<AdminAiCredits> {
    const { testers, accounts } = await readAiCredits(this.db.sql);
    const names = Object.keys(accounts);
    const from = names.map((a) => accounts[a]!.from);
    // Only what counts against a credit that is open now or was last.
    const rows = await this.db.sql<CreditRow[]>`
      SELECT c.account, c.capability::text AS capability, c.model_id, c.user_id,
             -- A room that was kept is counted with the member's project it is in.
             coalesce(p.project_id::text, c.project) AS project,
             count(*)::int AS calls, sum(c.pictures)::int AS pictures,
             coalesce(sum(c.cost_paise), 0)::text AS cost,
             coalesce(sum(c.held_paise) FILTER (WHERE c.cost_paise IS NULL), 0)::text AS held
        FROM ai_credit_calls c
        JOIN unnest(${pgArray(names)}::text[], ${pgArray(from)}::timestamptz[]) AS k (account, since)
          ON k.account = c.account AND c.created_at >= k.since
        LEFT JOIN home_rooms r ON r.owner_user_id = c.user_id AND r.id::text = c.project
        LEFT JOIN home_plans p ON p.id = r.plan_id
       GROUP BY 1, 2, 3, 4, 5`;
    const uuids = rows.flatMap((r) => (r.project && UUID.test(r.project) ? [r.project] : []));
    const [people, projects] = await Promise.all([
      this.db.sql<{ id: string; name: string | null }[]>`
        SELECT id, name FROM users
         WHERE id = ANY (${pgArray(rows.flatMap((r) => (r.user_id ? [r.user_id] : [])))}::uuid[])`,
      this.db.sql<{ id: string; name: string | null }[]>`
        SELECT id, name FROM home_projects WHERE id = ANY (${pgArray(uuids)}::uuid[])`,
    ]);
    const nameOf = (list: { id: string; name: string | null }[], id: string | null) =>
      list.find((x) => x.id === id)?.name ?? null;
    const together = <K extends object>(key: (r: CreditRow) => K) => {
      const sums = new Map<string, K & { calls: number; pictures: number; cost_paise: number }>();
      for (const r of rows) {
        const k = key(r);
        const at = JSON.stringify(k);
        const was = sums.get(at) ?? { ...k, calls: 0, pictures: 0, cost_paise: 0 };
        was.calls += r.calls;
        was.pictures += r.pictures;
        was.cost_paise += Number(r.cost) + Number(r.held);
        sums.set(at, was);
      }
      return [...sums.values()].sort((a, b) => b.cost_paise - a.cost_paise).slice(0, 100);
    };
    return {
      computed_at: now.toISOString(),
      testers: testers.length,
      accounts: names.map((account) => {
        const c = accounts[account]!;
        const own = rows.filter((r) => r.account === account);
        const sum = (f: (r: CreditRow) => number) => own.reduce((n, r) => n + f(r), 0);
        const used = sum((r) => Number(r.cost));
        const held = sum((r) => Number(r.held));
        const pct = c.paise ? Math.round((1000 * (used + held)) / c.paise) / 10 : 100;
        const state =
          now.getTime() < Date.parse(c.from)
            ? 'not_started'
            : now.getTime() >= Date.parse(c.until)
              ? 'ended'
              : pct >= 100
                ? 'spent'
                : pct >= 75
                  ? 'low'
                  : 'open';
        return {
          account,
          credit_paise: c.paise,
          used_paise: used,
          held_paise: held,
          left_paise: Math.max(0, c.paise - used - held),
          used_pct: pct,
          from: c.from,
          until: c.until,
          who: c.who,
          state,
          calls: sum((r) => r.calls),
          pictures: sum((r) => r.pictures),
        };
      }),
      by_model: together((r) => ({ account: r.account, capability: r.capability as AiCapability, model_id: r.model_id })), // prettier-ignore
      by_person: together((r) => ({ user_id: r.user_id, name: nameOf(people, r.user_id) })),
      by_project: together((r) => ({ project: r.project, name: nameOf(projects, r.project) })),
    };
  }

  /**
   * AI-11 (FR-7, `AI-Q11`): thumbs up and down on results made in the last 7 days, from the feedback
   * members already give per result (`ai_run_outputs.feedback`; `liked` is up, every other value is
   * down with that reason). The rate is reported with its count and is null with no answer.
   */
  async feedback(now = new Date()): Promise<AdminAiFeedback> {
    const since = new Date(now.getTime() - 7 * 86_400_000).toISOString();
    const rows = await this.db.sql<{ feedback: string; n: number }[]>`
      SELECT feedback::text AS feedback, count(*)::int AS n FROM ai_run_outputs
       WHERE feedback IS NOT NULL AND created_at >= ${since}::timestamptz
       GROUP BY feedback ORDER BY feedback`;
    const up = rows.find((r) => r.feedback === 'liked')?.n ?? 0;
    const reasons = rows
      .filter((r) => r.feedback !== 'liked')
      .map((r) => ({ reason: r.feedback as AiFeedback, count: Number(r.n) }));
    const down = reasons.reduce((n, r) => n + r.count, 0);
    return {
      computed_at: now.toISOString(),
      days: 7,
      up: Number(up),
      down,
      up_rate: up + down > 0 ? Number(up) / (up + down) : null,
      target_rate: AI_FEEDBACK_TARGET_RATE,
      reasons,
    };
  }
}
