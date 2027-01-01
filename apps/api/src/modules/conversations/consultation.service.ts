import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  CONSULTATION_PER_DAY,
  type ConsultationCreate,
  type ConsultationCreated,
  type ConsultationRequest,
  type ConsultationRespond,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { ENV, type Env } from '../../config/env';
import { DB } from '../../infra/infra.module';
import { assertAiOutputReleasable } from '../ai/output-review';
import { ownedVersion, shareVersionInConversation } from '../ai/redesign-card';
import { choiceRemoved } from '../projects/choice-removed';
import { projectAccess } from '../projects/project-access';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { projectFacts, requestText, responseText, windowsIssue } from './consultation-rules';
import { firstName, type Runner } from './conversation-views';
import { ConversationsService } from './conversations.service';

interface Row {
  id: string;
  conversation_id: string;
  home_project_id: string | null;
  room_type: ConsultationRequest['room_type'];
  area_sqft: number | null;
  budget_band: ConsultationRequest['budget_band'];
  timeline: ConsultationRequest['timeline'];
  locality_id: string | null;
  pincode: string | null;
  mode: ConsultationRequest['mode'];
  windows: ConsultationRequest['windows'];
  note: string | null;
  status: ConsultationRequest['status'];
  accepted_window: ConsultationRequest['accepted_window'];
  proposed_window: ConsultationRequest['accepted_window'];
  created_at: string | Date;
  hidden: boolean;
}

const iso = (v: string | Date) => new Date(v).toISOString().replace(/\.\d{3}Z$/, '.000Z');

/**
 * The request as one side sees it: the professional never gets the homeowner's project id, and the
 * member's words are left out while the message that carried them is held or removed by staff.
 */
export function consultationView(r: Row, side: 'homeowner' | 'professional'): ConsultationRequest {
  return {
    id: r.id,
    conversation_id: r.conversation_id,
    room_type: r.room_type,
    area_sqft: r.area_sqft,
    budget_band: r.budget_band,
    timeline: r.timeline,
    locality_id: r.locality_id,
    pincode: r.pincode,
    mode: r.mode,
    windows: r.windows,
    message: r.hidden ? null : r.note,
    status: r.status,
    accepted_window: r.accepted_window,
    created_at: iso(r.created_at),
    home_project_id: side === 'homeowner' ? r.home_project_id : null,
  };
}

const COLUMNS = sql`cr.id, cr.conversation_id, cr.home_project_id, cr.room_type, cr.area_sqft,
  cr.budget_band, cr.timeline, cr.locality_id, cr.pincode, cr.mode, cr.windows, cr.note, cr.status,
  cr.accepted_window, cr.proposed_window, cr.created_at,
  (m.moderation_hidden_at IS NOT NULL) AS hidden`;

const refuse = (path: string, rule: string) =>
  new ApiError('VALIDATION_FAILED', { fields: [{ path, rule }] });

async function today(runner: Runner): Promise<string> {
  const [d] = (await runner.execute(
    sql`SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date::text AS today`,
  )) as unknown as { today: string }[];
  return d!.today;
}

/** The latest request on a conversation. */
async function latest(runner: Runner, conversationId: string): Promise<Row | undefined> {
  const [row] = (await runner.execute(sql`
    SELECT ${COLUMNS} FROM consultation_requests cr JOIN messages m ON m.id = cr.message_id
     WHERE cr.conversation_id = ${conversationId}
     ORDER BY cr.created_at DESC, cr.id DESC LIMIT 1`)) as unknown as Row[];
  return row;
}

/**
 * HZ-09: the structured consultation request. It rides on the one conversation per pair: the first
 * message is plain text built from the facts (so every app shows it), and a `consultation_requests`
 * row keeps the same facts for the professional's brief and the pipeline. 404 while
 * `mvx_consultation` is off. Idempotent by the `Idempotency-Key` header (sending twice returns the
 * same request). Sharing a board or plan stays the existing `enquiry_project_share` grants, and a
 * Tatva AI concept the existing conversation share of that one version. The project itself changes
 * only when the member asked for it (`update_project`).
 */
@Injectable()
export class ConsultationService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly conversations: ConversationsService,
    private readonly idempotency: IdempotencyService,
    private readonly flags: FeatureFlagsService,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private async assertOn() {
    if (!(await this.flags.isOn('mvx_consultation'))) throw new ApiError('NOT_FOUND');
  }

  async create(
    actor: UserActor,
    body: ConsultationCreate,
    key: string | undefined,
    /** What goes with a new request, in its transaction. `body` is part of what a key stands for. */
    along?: { body: object; run: (tx: Tx, conversationId: string) => Promise<void> },
  ): Promise<{ status: number; body: ConsultationCreated; replayed: boolean }> {
    await this.assertOn();
    const limits = await this.conversations.limits();
    const gates = body.project_share ? await this.conversations.projectShareGates() : null;
    if (body.concept_version_ids) {
      await this.flags.assertOn('enquiry_project_share');
      await this.flags.assertOn('ai_redesign');
      await this.flags.assertOn('sharing');
    }
    const me = actor.userId;
    return this.handle.db.transaction(async (tx) => {
      const result = await this.idempotency.run(
        tx,
        {
          userId: me,
          scope: 'POST /conversations/consultation',
          key,
          body: along ? { ...body, along: along.body } : body,
        },
        async () => {
          // Checked only for a new request: a retry after midnight still returns the first one.
          const issue = windowsIssue(body.windows, await today(tx));
          if (issue) throw refuse('windows', issue);
          // One new request per member at a time, so requests sent together cannot pass the limit.
          await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`consultation:${me}`}))`);
          const [c] = (await tx.execute(sql`
            SELECT count(*)::int AS n FROM consultation_requests
             WHERE requested_by_user_id = ${me} AND created_at > now() - interval '24 hours'`)) as unknown as {
            n: number;
          }[];
          if ((c?.n ?? 0) >= CONSULTATION_PER_DAY)
            throw new ApiError('RATE_LIMITED', { retry_after_s: 3600 }, undefined, {
              'Retry-After': '3600',
            });
          if (body.home_project_id)
            await projectAccess(tx, me, body.home_project_id, 'view', { missing: 'NOT_FOUND' });
          let locality: string | null = null;
          if (body.locality_id) {
            const [l] = (await tx.execute(
              sql`SELECT name FROM localities WHERE id = ${body.locality_id} AND active`,
            )) as unknown as { name: string }[];
            if (!l) throw refuse('locality_id', 'unknown_locality');
            locality = l.name;
          }
          const started = await this.conversations.startEnquiry(
            tx,
            actor,
            {
              professional_id: body.professional_id,
              ...(body.locality_id ? { locality_id: body.locality_id } : {}),
              first_message: {
                body: requestText(body, locality),
                client_msg_id: body.client_msg_id,
                file_ids: [],
              },
              ...(body.project_share ? { project_share: body.project_share } : {}),
              ...(body.look ? { look: body.look } : {}),
            },
            limits,
            gates,
          );
          const conversationId = started.body.conversation.id;
          if (body.concept_version_ids)
            await this.shareConcepts(
              tx,
              me,
              conversationId,
              body.home_project_id!,
              body.concept_version_ids,
            );
          if (body.update_project) {
            // The owner or an editor, as any other change to the project.
            const head = await projectAccess(tx, me, body.home_project_id!, 'edit', {
              lock: true,
              missing: 'NOT_FOUND',
            });
            // "edit" also admits other member roles; this write is the owner's and editors'.
            if (head.role !== 'owner' && head.role !== 'editor') throw new ApiError('NOT_FOUND');
            if (head.archived) throw new ApiError('PROJECT_ARCHIVED');
            await tx.execute(sql`
              UPDATE home_projects
                 SET request_brief = coalesce(request_brief, '{}'::jsonb)
                                     || ${JSON.stringify(projectFacts(body))}::jsonb,
                     last_activity_at = now()
               WHERE id = ${head.id}`);
          }
          const [row] = (await tx.execute(sql`
            INSERT INTO consultation_requests
              (conversation_id, message_id, requested_by_user_id, home_project_id, room_type, area_sqft,
               budget_band, timeline, locality_id, pincode, mode, windows, note)
            VALUES (${conversationId}, ${started.messageId}, ${me}, ${body.home_project_id ?? null},
                    ${body.room_type}, ${body.area_sqft ?? null}, ${body.budget_band}, ${body.timeline},
                    ${body.locality_id ?? null}, ${body.pincode ?? null}, ${body.mode},
                    ${JSON.stringify(body.windows)}::jsonb, ${body.message ?? null})
            RETURNING id, conversation_id, home_project_id, room_type, area_sqft, budget_band, timeline,
                      locality_id, pincode, mode, windows, note, status, accepted_window, proposed_window,
                      created_at, false AS hidden`)) as unknown as Row[];
          await along?.run(tx, conversationId);
          return {
            status: started.status,
            resourceType: 'message',
            resourceId: started.messageId,
            body: { ...started.body, consultation: consultationView(row!, 'homeowner') },
          };
        },
        async (_type, messageId) => {
          const created = await this.conversations.createdOf(tx, actor, messageId);
          const [row] = (await tx.execute(
            sql`SELECT ${COLUMNS} FROM consultation_requests cr JOIN messages m ON m.id = cr.message_id
                 WHERE cr.message_id = ${messageId}`,
          )) as unknown as Row[];
          if (!row) throw new ApiError('NOT_FOUND');
          return { ...created, consultation: consultationView(row, 'homeowner') };
        },
      );
      return result;
    });
  }

  /**
   * FR-3: the ticked concepts, each as its own `redesign` message with the existing conversation
   * share of that one version. Only the project's owner, only their own Tatva AI versions that are
   * on that project, and only pictures that passed review; one refusal refuses the whole request.
   */
  private async shareConcepts(
    tx: Tx,
    me: string,
    conversationId: string,
    projectId: string,
    versionIds: string[],
  ): Promise<void> {
    const head = await projectAccess(tx, me, projectId, 'owner', { missing: 'NOT_FOUND' });
    if (head.archived) throw new ApiError('PROJECT_ARCHIVED');
    const [who] = (await tx.execute(sql`SELECT name FROM users WHERE id = ${me}`)) as unknown as {
      name: string | null;
    }[];
    let last: string | null = null;
    for (const versionId of versionIds) {
      const [onProject] = (await tx.execute(sql`
        SELECT pa.id FROM project_assets pa
          JOIN redesign_versions v ON v.id = pa.redesign_version_id AND v.made_with_ai AND v.deleted_at IS NULL
          JOIN design_projects p ON p.id = v.project_id
                                AND p.owner_user_id = ${me} AND p.deleted_at IS NULL
         WHERE pa.project_id = ${projectId} AND pa.kind = 'redesign_version'
           AND pa.redesign_version_id = ${versionId} AND pa.deleted_at IS NULL
           AND NOT ${choiceRemoved('pa')}`)) as unknown as {
        id: string;
      }[];
      if (!onProject) throw refuse('concept_version_ids', 'not_on_project');
      const version = await ownedVersion(tx, me, versionId, true);
      assertAiOutputReleasable(version.file_purpose, version.file_moderation);
      const { card, fallback } = await shareVersionInConversation(tx, this.audit, {
        me,
        version,
        conversationId,
        senderFirstName: firstName(who?.name ?? null),
        webUrl: this.env.PUBLIC_WEB_URL ?? '',
      });
      const [msg] = (await tx.execute(sql`
        INSERT INTO messages (conversation_id, sender_user_id, kind, body, card, client_msg_id, created_at)
        VALUES (${conversationId}, ${me}, 'redesign'::message_kind, ${fallback},
                ${JSON.stringify(card)}::jsonb, ${randomUUID()}, clock_timestamp())
        RETURNING id`)) as unknown as { id: string }[];
      last = msg!.id;
    }
    await tx.execute(sql`
      UPDATE conversations SET last_message_at = now(), homeowner_last_read_message_id = ${last}
       WHERE id = ${conversationId}`);
  }

  /** The latest request on a conversation, for either participant. */
  async get(actor: UserActor, conversationId: string): Promise<ConsultationRequest> {
    await this.assertOn();
    const { viewer } = await this.conversations.participant(this.handle.db, actor, conversationId);
    const row = await latest(this.handle.db, conversationId);
    if (!row) throw new ApiError('NOT_FOUND');
    return consultationView(row, viewer.side);
  }

  /**
   * The professional accepts one of the windows asked for, or proposes another. Both post a plain
   * message into the thread (so the homeowner is notified the usual way and older apps read it);
   * the request keeps the status for the pipeline.
   */
  async respond(
    actor: UserActor,
    conversationId: string,
    body: ConsultationRespond,
  ): Promise<ConsultationRequest> {
    await this.assertOn();
    const limits = await this.conversations.limits();
    const done = await this.handle.db.transaction(async (tx) => {
      // Locks the conversation, so two answers at once cannot both post a message.
      const { viewer } = await this.conversations.participant(tx, actor, conversationId, true);
      if (viewer.side !== 'professional')
        throw new ApiError('ROLE_REQUIRED', { required_role: 'professional' });
      const row = await latest(tx, conversationId);
      if (!row) throw new ApiError('NOT_FOUND');
      // The answer is for the request on the professional's screen, never for a newer one.
      if (row.id !== body.request_id)
        throw new ApiError(
          'INVALID_STATE',
          { reason: 'newer_request' },
          'They have sent a newer request. Open it and answer that one.',
        );
      if (row.status === 'declined' || row.status === 'accepted')
        throw refuse('action', 'already_answered');
      // A proposal sent again (a retry, a second tap) changes nothing and posts nothing.
      if (
        body.action === 'propose' &&
        row.status === 'proposed' &&
        row.proposed_window?.date === body.window.date &&
        row.proposed_window.part === body.window.part
      )
        return { view: consultationView(row, 'professional'), firstReplyOf: null };
      const window = body.action === 'accept' ? row.windows[body.window_index] : body.window;
      if (!window) throw refuse('window_index', 'no_such_window');
      // A day that has gone by since the request was sent cannot be accepted, or proposed.
      const issue = windowsIssue([window], await today(tx));
      if (issue) throw refuse(body.action === 'accept' ? 'window_index' : 'window', issue);
      const sent = await this.conversations.sendIn(
        tx,
        actor,
        conversationId,
        { body: responseText(body.action, window), client_msg_id: randomUUID() },
        limits,
      );
      await tx.execute(sql`
        UPDATE consultation_requests
           SET status = ${body.action === 'accept' ? 'accepted' : 'proposed'}, responded_at = now(),
               accepted_window = ${body.action === 'accept' ? JSON.stringify(window) : null}::jsonb,
               proposed_window = ${body.action === 'propose' ? JSON.stringify(window) : null}::jsonb
         WHERE id = ${row.id}`);
      const updated = await latest(tx, conversationId);
      return { view: consultationView(updated!, 'professional'), firstReplyOf: sent.firstReplyOf };
    });
    if (done.firstReplyOf) await this.conversations.enqueueFirstReplyStats(done.firstReplyOf);
    return done.view;
  }
}
