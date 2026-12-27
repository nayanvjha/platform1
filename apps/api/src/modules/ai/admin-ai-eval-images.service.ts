import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  candidateName,
  candidateStats,
  roundPictures,
  type EvalImageRatingRecord,
  type EvalPicture,
} from '@tatva/ai';
import {
  AI_ACCEPTANCE,
  EVAL_MIN_RATERS,
  STYLE_SPECS,
  chooseCandidate,
  type AdminEvalComparison,
  type AdminEvalImageRatingRequest,
  type AdminEvalNextImage,
  type AdminEvalRound,
  type EvalStyleChoice,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import type { Storage } from '@tatva/storage';
import { sql } from 'drizzle-orm';
import { AuditService } from '../../common/audit/audit.service';
import { ApiError } from '../../common/errors/api-error';
import { DB, STORAGE } from '../../infra/infra.module';
import {
  AdminAiEvalService,
  PAIR_LINK_TTL_S,
  ROOM_SETS,
  buildPairs,
  dedupeEvalRows,
  typeOf,
  type EvalRow,
} from './admin-ai-eval.service';

/**
 * AI-11 (FR-4, FR-5): the pictures of a comparison round rated one by one, and the candidates of
 * each round against the acceptance figures. A rater never receives a model, a provider, a candidate
 * or the brief with a picture. Report only: nothing here changes routing (FR-6, FR-9).
 */

const order = (...parts: string[]) => createHash('sha256').update(parts.join(':')).digest('hex');
const byHash = <T>(items: readonly T[], key: (t: T) => string): T[] =>
  [...items].sort((a, b) => (key(a) < key(b) ? -1 : 1));

/** The order one rater sees: mixed across candidates and cases, and stable when the page reloads. */
export function pictureOrder(staffId: string, pictures: readonly EvalPicture[]): EvalPicture[] {
  return byHash(pictures, (p) => order(staffId, p.ref));
}

/** Four styles for one picture: the one asked for and three others, the same four for every rater. */
export function styleChoices(
  staffId: string,
  picture: Pick<EvalPicture, 'ref' | 'style'> & { case_id: string },
): EvalStyleChoice[] | null {
  const { style } = picture;
  if (!style) return null;
  const others = byHash(
    STYLE_SPECS.filter((s) => s.slug !== style),
    (s) => order('styles', picture.case_id, s.slug),
  ).slice(0, AI_ACCEPTANCE['AI-Q3'].choices - 1);
  const asked = STYLE_SPECS.find((s) => s.slug === style)!;
  return byHash([asked, ...others], (s) => order(staffId, picture.ref, s.slug)).map((s) => ({
    slug: s.slug,
    name: s.display_name,
  }));
}

const jsonOf = (v: unknown) =>
  (typeof v === 'string' ? JSON.parse(v) : v) as Record<string, unknown>;

/** Runs of one round, newest round first; a run with no round name is a round of its own. */
export function rounds(rows: readonly EvalRow[]): EvalRow[][] {
  const out = new Map<string, EvalRow[]>();
  for (const r of rows) {
    const g = jsonOf(r.summary).group;
    const key = typeof g === 'string' ? `${r.set_version}|${g}` : r.id;
    out.set(key, [...(out.get(key) ?? []), r]);
  }
  return [...out.values()];
}

const ROUNDS_SHOWN = 20;

@Injectable()
export class AdminAiEvalImagesService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    @Inject(STORAGE) private readonly storage: Storage,
    private readonly audit: AuditService,
    private readonly evals: AdminAiEvalService,
  ) {}

  private async ratedBy(staffId: string, refs: readonly string[]): Promise<Set<string>> {
    if (refs.length === 0) return new Set();
    const rows = await this.db.sql<{ output_ref: string }[]>`
      SELECT output_ref FROM ai_eval_image_ratings
       WHERE rater_staff_id = ${staffId}::uuid AND output_ref = ANY (${[...refs]}::text[])`;
    return new Set(rows.map((r) => r.output_ref));
  }

  async next(id: string, staffId: string): Promise<AdminEvalNextImage> {
    const pictures = pictureOrder(staffId, roundPictures(await this.evals.round(id)));
    if (pictures.length === 0) return { state: 'empty' };
    const done = await this.ratedBy(
      staffId,
      pictures.map((p) => p.ref),
    );
    const left = pictures.filter((p) => !done.has(p.ref));
    const p = left[0];
    if (!p) return { state: 'done', rated: done.size };
    const sign = async (key: string) =>
      (await this.storage.signedRead(key, typeOf(key), PAIR_LINK_TTL_S)).url;
    return {
      state: 'image',
      image: {
        case_id: p.result.case_id,
        ref: p.ref,
        url: await sign(p.key),
        input_url: p.result.input_ref ? await sign(p.result.input_ref) : null,
        kind: p.result.kind,
        styles: styleChoices(staffId, { ...p, case_id: p.result.case_id }),
        left: left.length,
        total: pictures.length,
        expires_in_s: PAIR_LINK_TTL_S,
      },
    };
  }

  async rate(
    id: string,
    staffId: string,
    body: AdminEvalImageRatingRequest,
  ): Promise<{ id: string }> {
    const picture = roundPictures(await this.evals.round(id)).find((p) => p.ref === body.ref);
    if (!picture) throw new ApiError('NOT_FOUND');
    const choices = styleChoices(staffId, { ...picture, case_id: picture.result.case_id });
    // Asked and not answered, answered and not asked, or a style that was not one of the four.
    const answered = choices ? choices.some((c) => c.slug === body.style) : body.style === null;
    if (!answered) throw new ApiError('VALIDATION_FAILED');
    const right = choices ? body.style === picture.style : null;
    return this.db.db.transaction(async (tx) => {
      const rows = await tx.execute<{ id: string }>(sql`
        INSERT INTO ai_eval_image_ratings
               (eval_run_id, case_id, output_ref, rater_staff_id, quality, style_choice, style_right, flags)
        VALUES (${picture.run_id}::uuid, ${picture.result.case_id}, ${picture.ref}, ${staffId}::uuid,
                ${body.quality}, ${body.style}, ${right}, ${`{${body.flags.join(',')}}`}::text[])
        ON CONFLICT (output_ref, rater_staff_id) DO NOTHING
        RETURNING id`);
      const created = rows[0];
      if (!created) throw new ApiError('ALREADY_EXISTS');
      await this.audit.write(tx, {
        actor: { actorType: 'staff', actorId: staffId, reason: 'Blind eval rating' },
        action: 'ai.eval_image_rating',
        entityType: 'ai_eval_runs',
        entityId: picture.run_id,
        after: { ref: picture.ref, quality: body.quality, flags: body.flags },
      });
      return { id: created.id };
    });
  }

  async comparison(staffId: string, superAdmin: boolean): Promise<AdminEvalComparison> {
    // The newest rounds, each with every one of its runs: a limit on runs could cut a round in two
    // and leave a candidate out of its own comparison.
    const rows = await this.db.sql<EvalRow[]>`
      WITH runs AS (
        SELECT e.*, coalesce(e.set_version || '|' ||
                 ((CASE WHEN jsonb_typeof(e.summary) = 'string' AND left(e.summary #>> '{}', 1) = '{'
                        THEN (e.summary #>> '{}')::jsonb ELSE e.summary END)->>'group'),
                 e.id::text) AS round_key
          FROM ai_eval_runs e WHERE e.set_version LIKE ${ROOM_SETS}
      ), newest AS (
        SELECT round_key, max(created_at) AS newest_at FROM runs
         GROUP BY round_key ORDER BY newest_at DESC, round_key LIMIT ${ROUNDS_SHOWN}
      )
      SELECT r.id, r.capability::text AS capability, r.set_version, r.provider, r.model_id, r.results,
             r.summary,
             to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at
        FROM runs r JOIN newest n USING (round_key)
       ORDER BY n.newest_at DESC, r.round_key, r.created_at DESC, r.id`;
    const list = rounds(dedupeEvalRows(rows));
    const ids = list.flat().map((r) => r.id);
    const ratings = ids.length
      ? await this.db.sql<EvalImageRatingRecord[]>`
          SELECT output_ref, rater_staff_id, quality, style_right, flags
            FROM ai_eval_image_ratings WHERE eval_run_id = ANY (${ids}::uuid[])`
      : [];
    const pairs = ids.length
      ? await this.db.sql<{ pair_key: string }[]>`
          SELECT pair_key FROM ai_eval_ratings
           WHERE rater_staff_id = ${staffId}::uuid AND eval_run_id = ANY (${ids}::uuid[])`
      : [];
    const pairsDone = new Set(pairs.map((p) => p.pair_key));
    const mine = new Set(
      ratings.filter((r) => r.rater_staff_id === staffId).map((r) => r.output_ref),
    );
    return {
      min_raters: EVAL_MIN_RATERS,
      report_only: true,
      rounds: list.map((round): AdminEvalRound => {
        const first = round[0]!;
        const pictures = roundPictures(round);
        const left = pictures.filter((p) => !mine.has(p.ref)).length;
        const pairsLeft = round.some((r) =>
          buildPairs(r, round).some((p) => !pairsDone.has(p.pair_key)),
        );
        const base = {
          eval_run_id: first.id,
          created_at: first.created_at,
          set_version: first.set_version,
          real: round.every((r) => jsonOf(r.summary).real === true),
          pictures_left: left,
          pictures: pictures.length,
        };
        if (!superAdmin && (left > 0 || pairsLeft)) return { state: 'hidden', ...base };
        const stats = candidateStats(round, ratings);
        const { results, chosen } = chooseCandidate(stats);
        return {
          state: 'revealed',
          ...base,
          candidates: stats.map((s, i) => {
            const run = round.find((r) => candidateName(r) === s.candidate)!;
            const r = results[i]!;
            return {
              stats: s,
              provider: run.provider,
              model_id: run.model_id,
              verdicts: r.verdicts,
              result: r.outcome,
            };
          }),
          recommended: base.real ? chosen : null,
        };
      }),
    };
  }
}
