import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  PUBLIC_PHOTO_ANSWERS_MAX,
  type HomeStoryProfessional,
  type MyPhotoQuestion,
  type MyPhotoQuestionPage,
  type PhotoQuestionAnswer,
  type PhotoQuestionCreate,
  type PhotoQuestionDecline,
  type PhotoQuestionsQuery,
  type PhotoQuestionStatus,
  type ProPhotoQuestion,
  type ProPhotoQuestionPage,
  type PublicPhotoAnswers,
  type QuestionDeclineReason,
  type QuestionPhoto,
} from '@tatva/contracts';
import {
  ntf25DedupeKey,
  ntf25PhotoQuestion,
  ntf29DedupeKey,
  ntf29QuestionUpdate,
  screenContact,
} from '@tatva/core';
import {
  blockedBetweenSql,
  imagePublicSql,
  professionalPublicSql,
  questionStatusSql,
  type DbHandle,
} from '@tatva/db';
import type { Storage } from '@tatva/storage';
import { sql, type SQL } from 'drizzle-orm';
import type { Actor } from '../../common/access/access.guard';
import type { UserActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { decodeCursor, encodeCursor, inputHash } from '../../common/pagination/cursor';
import { ENV, type Env } from '../../config/env';
import { DB, STORAGE } from '../../infra/infra.module';
import { isoSql } from '../discovery/cards';
import { publicImage, type PublicFile } from '../discovery/images';
import { NotificationService } from '../notifications/notification.service';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { andNotReported, notReported } from '../safety/reported-sql';
import { CommunityLimitsService } from './community-limits.service';
import { notBlocked, PROFESSIONAL_JSON, viewerOf } from './follows.service';

type Runner = Pick<Tx, 'execute'>;

const PAGE = 20;
const DAY_S = 86_400;

interface QuestionRow {
  id: string;
  status: PhotoQuestionStatus;
  body: string;
  question_held: boolean;
  answer_body: string | null;
  answer_held: boolean;
  publish_wished: boolean;
  published: boolean;
  decline_reason: QuestionDeclineReason | null;
  asked_at: string;
  sort_at: string;
  expires_at: string;
  answered_at: string | null;
  image_id: string;
  project_id: string;
  project_title: string;
  file: PublicFile | null;
  professional: HomeStoryProfessional;
  pro_public: boolean;
  asker_user_id: string;
  asker_name: string | null;
}

const STATUS = sql.raw(questionStatusSql('q', 'pr', 'u'));

/** A question with its photo, project, professional and asker. */
const SELECT = sql`
  SELECT q.id, ${STATUS} AS status, q.body, q.question_hidden_at IS NOT NULL AS question_held,
         q.answer_body, q.answer_hidden_at IS NOT NULL AS answer_held,
         q.answer_publish_wished AS publish_wished, q.answer_published_at IS NOT NULL AS published,
         q.decline_reason, ${sql.raw(isoSql('q.asked_at'))} AS asked_at,
         to_char(q.asked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS sort_at,
         ${sql.raw(isoSql('q.expires_at'))} AS expires_at,
         ${sql.raw(isoSql('q.answered_at'))} AS answered_at,
         pi.id AS image_id, pp.id AS project_id, pp.title AS project_title,
         CASE WHEN ${sql.raw(imagePublicSql('pi', 'f', 'pp', 'pr', 'u'))}
              THEN json_build_object('id', f.id, 'variants', f.variants,
                                     'variants_meta', f.variants_meta) END AS file,
         ${sql.raw(PROFESSIONAL_JSON)} AS professional,
         ${sql.raw(professionalPublicSql('pr', 'u'))} AS pro_public,
         q.asker_user_id, asker.name AS asker_name
    FROM photo_questions q
    JOIN portfolio_images pi ON pi.id = q.portfolio_image_id
    JOIN files f ON f.id = pi.file_id
    JOIN portfolio_projects pp ON pp.id = pi.project_id
    JOIN professionals pr ON pr.id = q.professional_id AND pr.deleted_at IS NULL
    JOIN users u ON u.id = pr.user_id
    JOIN users asker ON asker.id = q.asker_user_id
   WHERE NOT ${sql.raw(blockedBetweenSql('q.asker_user_id', 'pr.user_id'))}`;

/**
 * PT-09 private questions on a photo (FR-6 to FR-8). 404 while `mvx_photo_questions` is off. Only the
 * asker and the professional read a question, each through their own list, and neither across a
 * block; staff read it only through a report. The professional gets the asker's first name, never an
 * id or a contact. Time is read, not waited for: past its 72 hours, or once the professional is
 * hidden or suspended, a waiting question reads as expired before the worker has swept it.
 *
 * Publishing: `publish` is the professional's wish. The answer becomes public only if
 * `mvx_photo_answers_public` (legal gate) is on when they answer, and is read only while it is on.
 */
@Injectable()
export class PhotoQuestionsService {
  private readonly cursorKey: Buffer;

  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    @Inject(STORAGE) private readonly storage: Storage,
    @Inject(ENV) env: Env,
    private readonly flags: FeatureFlagsService,
    private readonly limits: CommunityLimitsService,
    private readonly idempotency: IdempotencyService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
  ) {
    this.cursorKey = env.DISCOVERY_CURSOR_KEY
      ? Buffer.from(env.DISCOVERY_CURSOR_KEY, 'base64')
      : randomBytes(32);
  }

  private assertOn(): Promise<void> {
    return this.flags.assertOn('mvx_photo_questions');
  }

  // ---------------------------------------------------------------------------------------------
  // Asking

  async ask(
    actor: UserActor,
    imageId: string,
    body: PhotoQuestionCreate,
    key: string | undefined,
  ): Promise<{ status: number; body: MyPhotoQuestion; replayed: boolean }> {
    await this.assertOn();
    const me = actor.userId;
    const limits = await this.limits.get();
    return this.handle.db.transaction((tx) =>
      this.idempotency.run(
        tx,
        { userId: me, scope: 'POST /photos/{id}/questions', key, body: { ...body, imageId } },
        async () => {
          const [photo] = (await tx.execute(sql`
            SELECT pr.id AS professional_id, pr.user_id AS owner, pp.title
              FROM portfolio_images pi
              JOIN files f ON f.id = pi.file_id
              JOIN portfolio_projects pp ON pp.id = pi.project_id
              JOIN professionals pr ON pr.id = pp.professional_id
              JOIN users u ON u.id = pr.user_id
             WHERE pi.id = ${imageId}
               AND ${sql.raw(imagePublicSql('pi', 'f', 'pp', 'pr', 'u'))}
               AND ${sql.raw(professionalPublicSql('pr', 'u'))}
               AND ${notBlocked(me, 'pr.user_id')}`)) as unknown as {
            professional_id: string;
            owner: string;
            title: string;
          }[];
          if (!photo) throw new ApiError('NOT_FOUND');
          if (photo.owner === me) throw new ApiError('SELF_TARGET');
          checkLength(
            'question',
            body.question,
            limits.question_min_chars,
            limits.question_max_chars,
          );
          if (screenContact(body.question) !== null) throw new ApiError('BLOCKED_TEXT');
          if (!(await this.limits.askOpen(tx, photo.professional_id))) {
            throw new ApiError('QUESTIONS_CLOSED', { professional_id: photo.professional_id });
          }
          // One writer per member at a time, so concurrent questions cannot pass the limit together.
          await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`photo-question:${me}`}))`);
          await this.checkDailyLimit(tx, me, limits.questions_per_day);
          const [row] = (await tx.execute(sql`
            INSERT INTO photo_questions (portfolio_image_id, asker_user_id, professional_id, body, expires_at)
            VALUES (${imageId}, ${me}, ${photo.professional_id}, ${body.question},
                    now() + make_interval(hours => ${limits.answer_hours}))
            RETURNING id`)) as unknown as { id: string }[];
          const id = row!.id;
          await this.notifications.emit(tx, {
            userId: photo.owner,
            copy: ntf25PhotoQuestion(photo.title, limits.answer_hours),
            entity: { type: 'photo_question', id },
            dedupeKey: ntf25DedupeKey(id),
            actorUserId: me,
          });
          await this.audit.write(tx, {
            actor: { actorType: 'user', actorId: me },
            action: 'photo_question.ask',
            entityType: 'photo_question',
            entityId: id,
          });
          return {
            status: 201,
            resourceType: 'photo_question',
            resourceId: id,
            body: await this.mineById(tx, me, id),
          };
        },
        (_type, id) => this.mineById(tx, me, id),
      ),
    );
  }

  private async checkDailyLimit(tx: Tx, me: string, limit: number): Promise<void> {
    const [row] = (await tx.execute(sql`
      SELECT count(*)::int AS n,
             ceil(extract(epoch FROM min(asked_at) + interval '24 hours' - now()))::int AS wait
        FROM photo_questions
       WHERE asker_user_id = ${me} AND asked_at > now() - interval '24 hours'`)) as unknown as {
      n: number;
      wait: number | null;
    }[];
    if (row!.n < limit) return;
    const retryAfterS = Math.min(DAY_S, Math.max(1, row!.wait ?? DAY_S));
    throw new ApiError('QUESTION_LIMIT_REACHED', { limit, retry_after_s: retryAfterS }, undefined, {
      'Retry-After': String(retryAfterS),
    });
  }

  // ---------------------------------------------------------------------------------------------
  // Reading

  async mine(actor: UserActor, query: PhotoQuestionsQuery): Promise<MyPhotoQuestionPage> {
    await this.assertOn();
    const publicOn = await this.publicOn();
    const { rows, next } = await this.page(
      sql`q.asker_user_id = ${actor.userId}`,
      query,
      inputHash({ route: 'my-questions', user: actor.userId, status: query.status }),
    );
    // PT-10 FR-3: the question is the asker's own and stays; an answer they reported reads as held.
    const reported = new Set(
      (
        (await this.handle.db.execute(sql`
          SELECT target_id FROM reports
           WHERE reporter_user_id = ${actor.userId} AND target_type = 'photo_answer'
             AND status IN ('open', 'in_review')`)) as unknown as { target_id: string }[]
      ).map((r) => r.target_id),
    );
    return {
      data: await Promise.all(
        rows.map((r) =>
          this.toMine(reported.has(r.id) ? { ...r, answer_held: true } : r, publicOn),
        ),
      ),
      next_cursor: next,
    };
  }

  async forProfessional(
    actor: UserActor,
    query: PhotoQuestionsQuery,
  ): Promise<ProPhotoQuestionPage> {
    await this.assertOn();
    const publicOn = await this.publicOn();
    const { rows, next } = await this.page(
      sql`pr.user_id = ${actor.userId} AND ${notReported(actor.userId, 'photo_question', sql`q.id`)}`,
      query,
      inputHash({ route: 'pro-questions', user: actor.userId, status: query.status }),
    );
    return {
      data: await Promise.all(rows.map((r) => this.toPro(r, publicOn))),
      next_cursor: next,
    };
  }

  private async page(
    mine: SQL,
    query: PhotoQuestionsQuery,
    hash: string,
  ): Promise<{ rows: QuestionRow[]; next: string | null }> {
    const limit = query.limit ?? PAGE;
    const after = query.cursor ? decodeCursor(this.cursorKey, query.cursor, hash) : null;
    const rows = (await this.handle.db.execute(sql`
      ${SELECT} AND ${mine}
         ${query.status ? sql`AND ${STATUS} = ${query.status}` : sql``}
         ${after ? sql`AND (q.asked_at, q.id) < (${String(after.k[0])}::timestamptz, ${after.id}::uuid)` : sql``}
       ORDER BY q.asked_at DESC, q.id DESC LIMIT ${limit + 1}`)) as unknown as QuestionRow[];
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      rows: page,
      next:
        rows.length > limit && last
          ? encodeCursor(this.cursorKey, { k: [last.sort_at], id: last.id }, hash)
          : null,
    };
  }

  private async mineById(runner: Runner, me: string, id: string): Promise<MyPhotoQuestion> {
    const [row] = (await runner.execute(
      sql`${SELECT} AND q.id = ${id} AND q.asker_user_id = ${me}`,
    )) as unknown as QuestionRow[];
    if (!row) throw new ApiError('NOT_FOUND');
    return this.toMine(row, await this.publicOn());
  }

  /** Published answers under one photo. 404 while the legal gate is closed or the photo is not public. */
  async published(actor: Actor | undefined, imageId: string): Promise<PublicPhotoAnswers> {
    if (!(await this.publicOn())) throw new ApiError('NOT_FOUND');
    const viewer = viewerOf(actor);
    const [photo] = (await this.handle.db.execute(sql`
      SELECT 1 FROM portfolio_images pi
        JOIN files f ON f.id = pi.file_id
        JOIN portfolio_projects pp ON pp.id = pi.project_id
        JOIN professionals pr ON pr.id = pp.professional_id
        JOIN users u ON u.id = pr.user_id
       WHERE pi.id = ${imageId}
         AND ${sql.raw(imagePublicSql('pi', 'f', 'pp', 'pr', 'u'))}
         AND ${sql.raw(professionalPublicSql('pr', 'u'))}
         AND ${notBlocked(viewer, 'pr.user_id')}`)) as unknown as unknown[];
    if (!photo) throw new ApiError('NOT_FOUND');
    const rows = (await this.handle.db.execute(sql`
      ${SELECT} AND q.portfolio_image_id = ${imageId} AND q.status = 'answered'
         AND q.answer_published_at IS NOT NULL
         AND q.question_hidden_at IS NULL AND q.answer_hidden_at IS NULL
         AND asker.status = 'active' AND ${notBlocked(viewer, 'q.asker_user_id')}
         ${andNotReported(viewer, ['photo_question', 'photo_answer'], sql`q.id`)}
       ORDER BY q.answered_at DESC, q.id DESC
       LIMIT ${PUBLIC_PHOTO_ANSWERS_MAX}`)) as unknown as QuestionRow[];
    return {
      data: rows.map((r) => ({
        id: r.id,
        question: r.body,
        answer: r.answer_body!,
        professional: r.professional,
        answered_at: r.answered_at!,
      })),
    };
  }

  private publicOn(): Promise<boolean> {
    return this.flags.isOn('mvx_photo_answers_public');
  }

  // ---------------------------------------------------------------------------------------------
  // Answering and declining

  async answer(actor: UserActor, id: string, body: PhotoQuestionAnswer): Promise<ProPhotoQuestion> {
    await this.assertOn();
    const limits = await this.limits.get();
    const publicOn = await this.publicOn();
    return this.settle(actor, id, 'answered', publicOn, (row) => {
      if (row.question_held) throw new ApiError('INVALID_STATE', { held: true });
      checkLength('answer', body.answer, 1, limits.answer_max_chars);
      if (screenContact(body.answer) !== null) throw new ApiError('BLOCKED_TEXT');
      return sql`status = 'answered', answer_body = ${body.answer}, answered_at = now(),
                 closed_at = now(), answer_publish_wished = ${body.publish},
                 answer_published_at = ${body.publish && publicOn ? sql`now()` : sql`NULL`}`;
    });
  }

  async decline(
    actor: UserActor,
    id: string,
    body: PhotoQuestionDecline,
  ): Promise<ProPhotoQuestion> {
    await this.assertOn();
    return this.settle(
      actor,
      id,
      'declined',
      await this.publicOn(),
      () => sql`status = 'declined', decline_reason = ${body.reason}, closed_at = now()`,
    );
  }

  /** Locks the professional's own waiting question, applies the change, and tells the asker. */
  private async settle(
    actor: UserActor,
    id: string,
    outcome: 'answered' | 'declined',
    publicOn: boolean,
    change: (row: QuestionRow) => SQL,
  ): Promise<ProPhotoQuestion> {
    const read = (tx: Tx, lock: SQL) =>
      tx.execute(
        sql`${SELECT} AND q.id = ${id} AND pr.user_id = ${actor.userId} ${lock}`,
      ) as unknown as Promise<QuestionRow[]>;
    const row = await this.handle.db.transaction(async (tx) => {
      const [before] = await read(tx, sql`FOR UPDATE OF q`);
      if (!before) throw new ApiError('NOT_FOUND');
      if (before.status !== 'waiting') {
        throw new ApiError('INVALID_STATE', { status: before.status });
      }
      await tx.execute(sql`UPDATE photo_questions SET ${change(before)} WHERE id = ${id}`);
      await this.notifications.emit(tx, {
        userId: before.asker_user_id,
        copy: ntf29QuestionUpdate(outcome, before.project_title),
        entity: { type: 'photo_question', id },
        dedupeKey: ntf29DedupeKey(id),
        actorUserId: actor.userId,
      });
      await this.audit.write(tx, {
        actor: { actorType: 'user', actorId: actor.userId },
        action: outcome === 'answered' ? 'photo_question.answer' : 'photo_question.decline',
        entityType: 'photo_question',
        entityId: id,
        before: { status: 'waiting' },
        after: { status: outcome },
      });
      const [after] = await read(tx, sql``);
      return after!;
    });
    return this.toPro(row, publicOn);
  }

  // ---------------------------------------------------------------------------------------------
  // Views

  private async photo(r: QuestionRow): Promise<QuestionPhoto> {
    return {
      image_id: r.image_id,
      project_id: r.project_id,
      project_title: r.project_title,
      image: r.file
        ? await publicImage(this.storage, r.file, 'thumb', `Photo from ${r.project_title}`)
        : null,
    };
  }

  private isPublic(r: QuestionRow, publicOn: boolean): boolean {
    return publicOn && r.published && !r.question_held && !r.answer_held;
  }

  private async toMine(r: QuestionRow, publicOn: boolean): Promise<MyPhotoQuestion> {
    return {
      id: r.id,
      status: r.status,
      question: r.body,
      question_held: r.question_held,
      photo: await this.photo(r),
      professional: r.professional,
      answer: r.answer_held ? null : r.answer_body,
      answer_held: r.answer_held,
      answer_public: this.isPublic(r, publicOn),
      decline_reason: r.decline_reason,
      asked_at: r.asked_at,
      expires_at: r.expires_at,
      answered_at: r.answered_at,
      offer_consultation: ['declined', 'expired'].includes(r.status) && r.pro_public,
    };
  }

  private async toPro(r: QuestionRow, publicOn: boolean): Promise<ProPhotoQuestion> {
    const first = r.asker_name?.trim().split(/\s+/)[0]?.slice(0, 40);
    return {
      id: r.id,
      status: r.status,
      question: r.question_held ? null : r.body,
      question_held: r.question_held,
      photo: await this.photo(r),
      asker_first_name: first || null,
      answer: r.answer_body,
      answer_held: r.answer_held,
      publish_wished: r.publish_wished,
      answer_public: this.isPublic(r, publicOn),
      decline_reason: r.decline_reason,
      asked_at: r.asked_at,
      expires_at: r.expires_at,
      answered_at: r.answered_at,
    };
  }
}

function checkLength(field: 'question' | 'answer', text: string, min: number, max: number): void {
  if (text.length < min) throw new ApiError('VALIDATION_FAILED', { field, rule: 'too_short', min });
  if (text.length > max) throw new ApiError('VALIDATION_FAILED', { field, rule: 'too_long', max });
}
