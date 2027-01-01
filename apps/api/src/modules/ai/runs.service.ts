import { Inject, Injectable } from '@nestjs/common';
import {
  AI_ACTIVE_STATUSES,
  AI_USAGE_CAPABILITIES,
  AI_USAGE_RUNS,
  runUses,
  type AiMemberUsage,
  type AiRun,
  type AiRunList,
  type AiRunOutput,
  type AiRunSummary,
  type AiRunsQuery,
  type AdminAiRunList,
  type AdminAiRunsQuery,
  type ReportAiOutput,
  type SaveAiOutputToBoard,
  type UpdateAiRunOutput,
  CLIENT_FEATURE,
} from '@tatva/contracts';
import { type DbHandle } from '@tatva/db';
import { AI_RETENTION_JOB, type AiRetentionData } from '@tatva/storage';
import type { Queue } from 'bullmq';
import { randomBytes } from 'node:crypto';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { OUTPUT_NOT_DELETED } from './deleted-output';
import { gateErrorCode, gateRunFields } from './gate-answer';
import { enterFirmOf, isFirmStaff } from '../../common/firm-scope';
import { assertAiOutputReleasable } from './output-review';
import { rememberWrongStyle } from '../workspace/preferences';
import { decodeCursor, encodeCursor } from '../../common/pagination/cursor';
import { clientHasFeature } from '../../common/request-context';
import { ENV, type Env } from '../../config/env';
import { AI_JOBS, DB } from '../../infra/infra.module';
import { ReportsService } from '../safety/reports.service';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import { iso, isoOrNull, pgArray } from './sql-values';

interface RunRow {
  id: string;
  user_id: string;
  firm_id: string | null;
  capability: AiRun['capability'];
  status: AiRun['status'];
  provider: string | null;
  model_id: string | null;
  region: string | null;
  prompt_version: string;
  data_left_india: boolean;
  output: Record<string, unknown> | null;
  progress: Record<string, unknown>;
  error_code: string | null;
  created_at: string;
  finished_at: string | null;
}

interface OutputRow {
  id: string;
  run_id: string;
  variant_index: number;
  file_id: string | null;
  kept: boolean;
  feedback: AiRunOutput['feedback'];
  feedback_text: string | null;
}

const toOutput = (o: OutputRow): AiRunOutput => ({
  id: o.id,
  variant_index: o.variant_index,
  file_id: o.file_id,
  kept: o.kept,
  feedback: o.feedback,
  feedback_text: o.feedback_text,
});

/**
 * Batch A24 reads and owner actions on runs (MB-8 T14, 21/08 C.3). Every read is owner-only and
 * answers 404 `AI_RUN_NOT_FOUND` for any other id (IDOR rule, prompt 09 section 10 item 10).
 */
interface SummaryRow {
  id: string;
  capability: AiRun['capability'];
  status: AiRun['status'];
  created_at: string;
}

@Injectable()
export class AiRunsService {
  private readonly cursorKey: Buffer;

  constructor(
    @Inject(DB) private readonly db: DbHandle,
    @Inject(AI_JOBS) private readonly queue: Queue,
    @Inject(ENV) env: Env,
    private readonly settings: SettingsService,
    private readonly reports: ReportsService,
  ) {
    this.cursorKey = env.DISCOVERY_CURSOR_KEY
      ? Buffer.from(env.DISCOVERY_CURSOR_KEY, 'base64')
      : randomBytes(32);
  }

  private async own(actor: UserActor, id: string): Promise<RunRow> {
    const read = () => this.db.sql<RunRow[]>`
      SELECT id, user_id, firm_id, capability, status, provider, model_id, region, prompt_version, data_left_india,
             output, progress, error_code, created_at, finished_at
        FROM ai_runs WHERE id = ${id} AND user_id = ${actor.userId} AND deleted_at IS NULL`;
    let [run] = await read();
    // A run made for a firm is the firm's: it closes to a person who has left.
    if (!run && (await enterFirmOf(this.db.db, actor.userId, 'ai_run', id))) [run] = await read();
    if (!run || (run.firm_id && !(await isFirmStaff(this.db.db, actor.userId, run.firm_id))))
      throw new ApiError('AI_RUN_NOT_FOUND');
    return run;
  }

  private async outputs(runIds: string[]): Promise<OutputRow[]> {
    if (runIds.length === 0) return [];
    return this.db.sql<OutputRow[]>`
      SELECT o.id, o.run_id, o.variant_index, o.file_id, o.kept, o.feedback, o.feedback_text
        FROM ai_run_outputs o
       WHERE o.run_id = ANY (${pgArray(runIds)}::uuid[]) AND ${this.db.sql.unsafe(OUTPUT_NOT_DELETED)}
       ORDER BY o.run_id, o.variant_index`;
  }

  /**
   * 047, 058: the home project each run was made for, by name. A run names its project itself, or
   * through the room design its specification belongs to. A project the caller has left, or that was
   * deleted, is not named. Null when the client cannot read the field (`ai_run_project`).
   */
  private async projectNames(
    actor: UserActor,
    runIds: string[],
  ): Promise<ReadonlyMap<string, string> | null> {
    if (!clientHasFeature(CLIENT_FEATURE.aiRunProject)) return null;
    if (runIds.length === 0) return new Map();
    const rows = await this.db.sql<{ run_id: string; name: string }[]>`
      SELECT r.id AS run_id, h.name
        FROM ai_runs r
        LEFT JOIN workspace_specs s ON s.id = r.spec_id
        LEFT JOIN design_projects d ON d.id = s.project_id AND d.deleted_at IS NULL
        JOIN home_projects h ON h.id = COALESCE(r.project_id, d.home_project_id) AND h.deleted_at IS NULL
       WHERE r.id = ANY (${pgArray(runIds)}::uuid[]) AND r.user_id = ${actor.userId}
         AND (h.owner_user_id = ${actor.userId}
              OR EXISTS (SELECT 1 FROM project_members m
                          WHERE m.project_id = h.id AND m.user_id = ${actor.userId} AND m.status = 'active'))`;
    return new Map(rows.map((r) => [r.run_id, r.name]));
  }

  async get(actor: UserActor, id: string): Promise<AiRun> {
    const r = await this.own(actor, id);
    const names = await this.projectNames(actor, [r.id]);
    const outs = await this.outputs([r.id]);
    const read = gateRunFields(r.progress, r.output);
    const progress = read.progress as AiRun['progress'] | null;
    return {
      id: r.id,
      capability: r.capability,
      status: r.status,
      created_at: iso(r.created_at),
      kept_count: outs.filter((o) => o.kept).length,
      cover_output_id: outs.find((o) => o.file_id)?.id ?? null,
      ...(names ? { project_name: names.get(r.id) ?? null } : {}),
      progress: progress?.stage ? progress : { stage: 'queued' },
      output: read.output,
      outputs: outs.map(toOutput),
      provenance: {
        provider: r.provider,
        model_id: r.model_id,
        region: r.region,
        prompt_version: r.prompt_version,
        data_left_india: r.data_left_india,
      },
      error_code: gateErrorCode((r.error_code as AiRun['error_code']) ?? null),
      finished_at: isoOrNull(r.finished_at),
    };
  }

  /** A room design whose project was deleted cannot be opened, so no list offers it. */
  private openable() {
    return this.db.sql`NOT EXISTS (
      SELECT 1 FROM room_redesigns rr JOIN design_projects dp ON dp.id = rr.project_id
       WHERE rr.run_id = r.id AND dp.deleted_at IS NOT NULL)`;
  }

  async list(actor: UserActor, q: AiRunsQuery): Promise<AiRunList> {
    const limit = q.limit ?? 20;
    const after = q.cursor ? decodeCursor(this.cursorKey, q.cursor, 'ai-runs') : null;
    const rows = await this.db.sql<SummaryRow[]>`
      SELECT r.id, r.capability, r.status, r.created_at FROM ai_runs r
       WHERE r.user_id = ${actor.userId} AND r.deleted_at IS NULL
         AND NOT (r.params @> '{"stage":"intake"}'::jsonb)
         AND NOT (r.params @> '{"kind":"board_brief"}'::jsonb)
         -- SMC-10: neither a search nor room talk is a design, and an installed app refuses a list
         -- naming one.
         AND r.capability NOT IN ('search_parse', 'room_talk')
         AND ${this.openable()}
         ${q.capability ? this.db.sql`AND r.capability = ${q.capability}::ai_capability` : this.db.sql``}
         ${q.kept === '1' ? this.db.sql`AND EXISTS (SELECT 1 FROM ai_run_outputs o WHERE o.run_id = r.id AND o.kept)` : this.db.sql``}
         ${q.kept === '0' ? this.db.sql`AND NOT EXISTS (SELECT 1 FROM ai_run_outputs o WHERE o.run_id = r.id AND o.kept)` : this.db.sql``}
         ${after ? this.db.sql`AND (r.created_at, r.id) < (${String(after.k[0])}::timestamptz, ${after.id})` : this.db.sql``}
       ORDER BY r.created_at DESC, r.id DESC LIMIT ${limit + 1}`;
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    const names = await this.projectNames(
      actor,
      page.map((r) => r.id),
    );
    const data = await this.summaries(page);
    return {
      data: names ? data.map((r) => ({ ...r, project_name: names.get(r.id) ?? null })) : data,
      next_cursor:
        rows.length > limit && last
          ? encodeCursor(this.cursorKey, { k: [iso(last.created_at)], id: last.id }, 'ai-runs')
          : null,
    };
  }

  /**
   * H-11 (A1, `GET /home/continue`): the caller's AI designs worth picking up, newest first. The
   * filter is `isContinuableAiRun` from @tatva/core in SQL, so the limit counts only rows Home shows:
   * generating, failed, or finished with a kept concept (D-A1-04).
   */
  async recentForHome(userId: string, limit: number): Promise<AiRunSummary[]> {
    const rows = await this.db.sql<SummaryRow[]>`
      SELECT r.id, r.capability, r.status, r.created_at FROM ai_runs r
       WHERE r.user_id = ${userId} AND r.deleted_at IS NULL
         AND r.capability NOT IN ('search_parse', 'room_talk')
         AND ${this.openable()}
         AND (r.status IN ('queued', 'running', 'partial', 'failed')
              OR (r.status = 'done'
                  AND EXISTS (SELECT 1 FROM ai_run_outputs o WHERE o.run_id = r.id AND o.kept)))
       ORDER BY r.created_at DESC, r.id DESC LIMIT ${limit}`;
    return this.summaries(rows);
  }

  /**
   * AI-10 (`GET /ai/usage`): the caller's newest picture runs and whether each used something. The
   * typical time is the median over everybody's good runs: a duration only, no run or person in it.
   */
  async usage(actor: UserActor): Promise<AiMemberUsage> {
    const caps = pgArray([...AI_USAGE_CAPABILITIES]);
    const [runs, typical] = await Promise.all([
      this.db.sql<
        {
          id: string;
          capability: AiMemberUsage['runs'][number]['capability'];
          status: string;
          created_at: Date | string;
          started_at: Date | string | null;
          returned: boolean;
          surface_steps: number;
        }[]
      >`
        SELECT id, capability::text AS capability, status::text AS status, created_at, started_at,
               (coalesce(output->>'usage_returned', '') = 'true'
                 OR coalesce(progress->>'use_returned', '') = 'true') AS returned,
               CASE WHEN jsonb_typeof(params->'surface_steps') = 'array'
                    THEN jsonb_array_length(params->'surface_steps') ELSE 0 END AS surface_steps
          FROM ai_runs
         WHERE user_id = ${actor.userId} AND deleted_at IS NULL
           AND capability::text = ANY (${caps}::text[])
         ORDER BY created_at DESC, id DESC LIMIT ${AI_USAGE_RUNS}`,
      this.db.sql<{ capability: AiMemberUsage['typical'][number]['capability']; ms: number }[]>`
        SELECT capability, percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms)::float8 AS ms
          FROM (SELECT capability::text AS capability, latency_ms,
                       row_number() OVER (PARTITION BY capability ORDER BY created_at DESC) AS n
                  FROM ai_runs
                 WHERE status = 'done' AND latency_ms > 0
                   AND created_at > now() - interval '30 days'
                   AND capability::text = ANY (${caps}::text[])) r
         WHERE n <= 50 GROUP BY capability HAVING count(*) >= 10`,
    ]);
    return {
      typical: typical.map((t) => ({
        capability: t.capability,
        seconds: Math.max(5, Math.round(Number(t.ms) / 5000) * 5),
      })),
      runs: runs.map((r) => ({
        run_id: r.id,
        capability: r.capability,
        at: iso(r.created_at),
        use: (AI_ACTIVE_STATUSES as readonly string[]).includes(r.status)
          ? 'pending'
          : r.returned || !r.started_at
            ? 'returned'
            : 'used',
        uses: runUses(r.capability, { surface_steps: Array(Number(r.surface_steps)).fill(null) }),
      })),
    };
  }

  private async summaries(rows: SummaryRow[]): Promise<AiRunSummary[]> {
    const outs = await this.outputs(rows.map((r) => r.id));
    const covers = await this.coverFiles(outs);
    return rows.map((r) => {
      const mine = outs.filter((o) => o.run_id === r.id);
      return {
        id: r.id,
        capability: r.capability,
        status: r.status,
        created_at: iso(r.created_at),
        kept_count: mine.filter((o) => o.kept).length,
        cover_output_id: mine.find((o) => o.file_id)?.id ?? null,
        ...(covers
          ? { cover_file_id: mine.find((o) => o.file_id && covers.has(o.file_id))?.file_id ?? null }
          : {}),
      };
    });
  }

  /** The pictures among these outputs that still exist. Null when the client cannot read the field. */
  private async coverFiles(outs: OutputRow[]): Promise<Set<string> | null> {
    if (!clientHasFeature(CLIENT_FEATURE.aiRunCover)) return null;
    const ids = outs.flatMap((o) => (o.file_id ? [o.file_id] : []));
    if (ids.length === 0) return new Set();
    const live = await this.db.sql<{ id: string }[]>`
      SELECT id FROM files WHERE id = ANY (${pgArray(ids)}::uuid[]) AND deleted_at IS NULL`;
    return new Set(live.map((f) => f.id));
  }

  /** 202 when queued, running or partial; 409 otherwise. Finished concepts are kept (21/04 section 6.2). */
  async cancel(actor: UserActor, id: string): Promise<void> {
    const r = await this.own(actor, id);
    if (!(AI_ACTIVE_STATUSES as readonly string[]).includes(r.status))
      throw new ApiError('AI_RUN_NOT_CANCELLABLE');
    await this.db
      .sql`UPDATE ai_runs SET cancel_requested_at = coalesce(cancel_requested_at, now()) WHERE id = ${id}`;
  }

  /**
   * Soft delete; J-31 purges its files now. Board items that saved an output resolve to "deleted".
   * The output (and the person's corrections in it, TB2.3) goes at once; cost and provenance stay.
   * The photo check of the same photo goes with it, so J-31 can purge the photo too.
   */
  async remove(actor: UserActor, id: string): Promise<void> {
    await this.own(actor, id);
    await this.db.sql`
      UPDATE ai_runs SET deleted_at = now(), cancel_requested_at = coalesce(cancel_requested_at, now()),
             output = NULL
       WHERE id = ${id}`;
    await this.db.sql`
      UPDATE ai_runs i SET deleted_at = now()
        FROM ai_runs r
       WHERE r.id = ${id} AND i.user_id = r.user_id AND i.deleted_at IS NULL
         AND i.params @> '{"stage":"intake"}'::jsonb AND i.input_file_ids && r.input_file_ids`;
    await this.queue.add(AI_RETENTION_JOB, { runId: id } satisfies AiRetentionData, {
      jobId: `j31-${id}`,
    });
  }

  async updateOutput(
    actor: UserActor,
    id: string,
    outputId: string,
    body: UpdateAiRunOutput,
  ): Promise<AiRunOutput> {
    await this.own(actor, id);
    // ARD 07: "Wrong style" on a workspace concept is remembered in the same transaction.
    const rows = await this.db.sql.begin(async (tx) => {
      const updated = await tx<OutputRow[]>`
        UPDATE ai_run_outputs SET
          kept = ${body.kept ?? tx`kept`},
          kept_at = ${body.kept === undefined ? tx`kept_at` : body.kept ? tx`coalesce(kept_at, now())` : null},
          feedback = ${body.feedback === undefined ? tx`feedback` : tx`${body.feedback}::ai_feedback`},
          feedback_text = ${body.feedback_text === undefined ? tx`feedback_text` : body.feedback_text}
         WHERE id = ${outputId} AND run_id = ${id}
         RETURNING id, run_id, variant_index, file_id, kept, feedback, feedback_text`;
      if (updated[0] && body.feedback === 'wrong_style') await rememberWrongStyle(tx, outputId);
      return updated;
    });
    if (!rows[0]) throw new ApiError('AI_RUN_NOT_FOUND');
    return toOutput(rows[0]);
  }

  /** The owner reports an output through the P10 reports model (target `ai_output`, never auto-hidden). */
  async report(actor: UserActor, id: string, body: ReportAiOutput, key: string | undefined) {
    await this.own(actor, id);
    const out = await this.db.sql<
      { id: string }[]
    >`SELECT id FROM ai_run_outputs WHERE id = ${body.output_id} AND run_id = ${id}`;
    if (!out[0]) throw new ApiError('AI_RUN_NOT_FOUND');
    return this.reports.create(
      actor,
      {
        target_type: 'ai_output',
        target_id: body.output_id,
        reason: body.reason,
        ...(body.note ? { note: body.note } : {}),
      },
      key,
    );
  }

  /**
   * Saves an output to one of the owner's boards as an `ai_design` item (CP-6). The boards area must be
   * on; the board must be the caller's. A new board is created inline when `board_id` is absent.
   */
  async saveToBoard(
    actor: UserActor,
    id: string,
    body: SaveAiOutputToBoard,
  ): Promise<{ board_id: string; item_id: string }> {
    const boards = await this.settings.get(
      SETTING.boardsFeatures.key,
      SETTING.boardsFeatures.schema,
    );
    if (!boards.enabled) throw new ApiError('NOT_FOUND');
    await this.own(actor, id);
    const out = await this.db.sql<
      { id: string; file_id: string | null; purpose: string | null; moderation: string | null }[]
    >`
      SELECT o.id, o.file_id, f.purpose::text AS purpose, f.moderation_status::text AS moderation
        FROM ai_run_outputs o LEFT JOIN files f ON f.id = o.file_id
       WHERE o.id = ${body.output_id} AND o.run_id = ${id}
         AND ${this.db.sql.unsafe(OUTPUT_NOT_DELETED)}`;
    if (!out[0]?.file_id) throw new ApiError('AI_RUN_NOT_FOUND');
    // ARD 13 (D-ARD-20): a board can be shared, so only an approved AI image goes on one.
    assertAiOutputReleasable(out[0].purpose, out[0].moderation);
    return this.db.sql.begin(async (tx) => {
      let boardId = body.board_id;
      if (boardId) {
        const b = await tx<{ id: string }[]>`
          SELECT id FROM boards WHERE id = ${boardId} AND owner_user_id = ${actor.userId} AND deleted_at IS NULL FOR UPDATE`;
        if (!b[0]) throw new ApiError('BOARD_NOT_FOUND');
      } else {
        const name = body.new_board_name ?? 'My Tatva AI designs';
        const [b] = await tx<{ id: string }[]>`
          INSERT INTO boards (owner_user_id, name, made_with_ai) VALUES (${actor.userId}, ${name}, true) RETURNING id`;
        boardId = b!.id;
      }
      const exists = await tx<{ id: string }[]>`
        SELECT id FROM board_items WHERE board_id = ${boardId} AND ai_run_output_id = ${body.output_id}`;
      if (exists[0]) throw new ApiError('BOARD_ITEM_EXISTS', { item_id: exists[0].id });
      const [item] = await tx<{ id: string }[]>`
        INSERT INTO board_items (board_id, kind, ai_run_output_id, file_id, snapshot, sort_order, added_by_user_id)
        VALUES (${boardId}, 'ai_design', ${body.output_id}, ${out[0]!.file_id}, ${JSON.stringify({ made_with_ai: true })}::jsonb,
                (SELECT coalesce(max(sort_order), 0) + 1 FROM board_items WHERE board_id = ${boardId}), ${actor.userId})
        RETURNING id`;
      await tx`UPDATE boards SET updated_at = now() WHERE id = ${boardId}`;
      return { board_id: boardId, item_id: item!.id };
    });
  }

  /** Staff list with provenance; the output only with an access reason (audited by the controller). */
  async adminList(q: AdminAiRunsQuery): Promise<AdminAiRunList> {
    const limit = q.limit ?? 50;
    const after = q.cursor ? decodeCursor(this.cursorKey, q.cursor, 'admin-ai-runs') : null;
    const rows = await this.db.sql<(RunRow & Record<string, unknown>)[]>`
      SELECT id, capability, status, provider, model_id, region, prompt_version, data_left_india, attempt,
             tokens_in, tokens_out, images_out, cost_paise, latency_ms, error_code, created_at, finished_at,
             ${q.include === 'output' ? this.db.sql`output` : this.db.sql`NULL::jsonb AS output`}
        FROM ai_runs WHERE true
         ${q.capability ? this.db.sql`AND capability = ${q.capability}::ai_capability` : this.db.sql``}
         ${q.status ? this.db.sql`AND status = ${q.status}::ai_run_status` : this.db.sql``}
         ${q.provider ? this.db.sql`AND provider = ${q.provider}` : this.db.sql``}
         ${q.from ? this.db.sql`AND created_at >= (${q.from}::date)::timestamp AT TIME ZONE 'Asia/Kolkata'` : this.db.sql``}
         ${q.to ? this.db.sql`AND created_at < (${q.to}::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata'` : this.db.sql``}
         ${q.left_india ? this.db.sql`AND data_left_india = ${q.left_india === 'yes'}` : this.db.sql``}
         ${after ? this.db.sql`AND (created_at, id) < (${String(after.k[0])}::timestamptz, ${after.id})` : this.db.sql``}
       ORDER BY created_at DESC, id DESC LIMIT ${limit + 1}`;
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      data: page.map((r) => ({
        id: r.id,
        capability: r.capability,
        status: r.status,
        provider: r.provider,
        model_id: r.model_id,
        region: r.region,
        prompt_version: r.prompt_version,
        data_left_india: r.data_left_india,
        attempt: Number(r.attempt),
        tokens_in: Number(r.tokens_in),
        tokens_out: Number(r.tokens_out),
        images_out: Number(r.images_out),
        cost_paise: Number(r.cost_paise),
        latency_ms: r.latency_ms === null ? null : Number(r.latency_ms),
        error_code: r.error_code,
        created_at: iso(r.created_at),
        finished_at: isoOrNull(r.finished_at),
        ...(q.include === 'output' ? { output: r.output } : {}),
      })),
      next_cursor:
        rows.length > limit && last
          ? encodeCursor(
              this.cursorKey,
              { k: [iso(last.created_at)], id: last.id },
              'admin-ai-runs',
            )
          : null,
    };
  }
}
