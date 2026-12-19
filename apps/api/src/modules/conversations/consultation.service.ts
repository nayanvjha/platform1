import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  CONSULTATION_PER_DAY,
  ConsultationWindow,
  type ConsultationCreate,
  type ConsultationCreated,
  type ConsultationRequest,
  type ConsultationRespond,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { DB } from '../../infra/infra.module';
import { projectAccess } from '../projects/project-access';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { requestText, responseText, windowsIssue } from './consultation-rules';
import { loadConversation, sideOf } from './conversation-views';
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
  created_at: string | Date;
}

const iso = (v: string | Date) => new Date(v).toISOString().replace(/\.\d{3}Z$/, '.000Z');

/** The request as one side sees it: the professional never gets the homeowner's project id. */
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
    message: r.note,
    status: r.status,
    accepted_window: r.accepted_window,
    created_at: iso(r.created_at),
    home_project_id: side === 'homeowner' ? r.home_project_id : null,
  };
}

const COLUMNS = sql`cr.id, cr.conversation_id, cr.home_project_id, cr.room_type, cr.area_sqft,
  cr.budget_band, cr.timeline, cr.locality_id, cr.pincode, cr.mode, cr.windows, cr.note, cr.status,
  cr.accepted_window, cr.created_at`;

/**
 * HZ-09: the structured consultation request. It rides on the one conversation per pair: the first
 * message is plain text built from the facts (so every app shows it), and a `consultation_requests`
 * row keeps the same facts for the professional's brief and the pipeline. 404 while
 * `mvx_consultation` is off. Idempotent by the `Idempotency-Key` header (sending twice returns the
 * same request). Sharing a board or plan stays the existing `enquiry_project_share` grants.
 */
@Injectable()
export class ConsultationService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly conversations: ConversationsService,
    private readonly idempotency: IdempotencyService,
    private readonly flags: FeatureFlagsService,
  ) {}

  private async assertOn() {
    if (!(await this.flags.isOn('mvx_consultation'))) throw new ApiError('NOT_FOUND');
  }

  async create(
    actor: UserActor,
    body: ConsultationCreate,
    key: string | undefined,
  ): Promise<{ status: number; body: ConsultationCreated; replayed: boolean }> {
    await this.assertOn();
    const limits = await this.conversations.limits();
    const gates = body.project_share ? await this.conversations.projectShareGates() : null;
    const me = actor.userId;
    return this.handle.db.transaction(async (tx) => {
      const [d] = (await tx.execute(
        sql`SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date::text AS today`,
      )) as unknown as { today: string }[];
      const issue = windowsIssue(body.windows, d!.today);
      if (issue)
        throw new ApiError('VALIDATION_FAILED', { fields: [{ path: 'windows', rule: issue }] });
      const result = await this.idempotency.run(
        tx,
        { userId: me, scope: 'POST /conversations/consultation', key, body },
        async () => {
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
            if (!l)
              throw new ApiError('VALIDATION_FAILED', {
                fields: [{ path: 'locality_id', rule: 'unknown_locality' }],
              });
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
            } as never,
            limits,
            gates,
          );
          const conversationId = started.body.conversation.id;
          const [row] = (await tx.execute(sql`
            INSERT INTO consultation_requests
              (conversation_id, message_id, requested_by_user_id, home_project_id, room_type, area_sqft,
               budget_band, timeline, locality_id, pincode, mode, windows, note)
            VALUES (${conversationId}, ${started.messageId}, ${me}, ${body.home_project_id ?? null},
                    ${body.room_type}, ${body.area_sqft ?? null}, ${body.budget_band}, ${body.timeline},
                    ${body.locality_id ?? null}, ${body.pincode ?? null}, ${body.mode},
                    ${JSON.stringify(body.windows)}::jsonb, ${body.message ?? null})
            RETURNING id, conversation_id, home_project_id, room_type, area_sqft, budget_band, timeline,
                      locality_id, pincode, mode, windows, note, status, accepted_window, created_at`)) as unknown as Row[];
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
            sql`SELECT ${COLUMNS} FROM consultation_requests cr WHERE cr.message_id = ${messageId}`,
          )) as unknown as Row[];
          if (!row) throw new ApiError('NOT_FOUND');
          return { ...created, consultation: consultationView(row, 'homeowner') };
        },
      );
      return result;
    });
  }

  /** The latest request on a conversation, for either participant. */
  async get(actor: UserActor, conversationId: string): Promise<ConsultationRequest> {
    await this.assertOn();
    const conv = await loadConversation(this.handle.db, conversationId, actor.userId);
    if (!conv) throw new ApiError('NOT_FOUND');
    const side = sideOf(conv, actor.userId);
    const [row] = (await this.handle.db.execute(sql`
      SELECT ${COLUMNS} FROM consultation_requests cr
       WHERE cr.conversation_id = ${conversationId} ORDER BY cr.created_at DESC LIMIT 1`)) as unknown as Row[];
    if (!row) throw new ApiError('NOT_FOUND');
    return consultationView(row, side);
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
    const conv = await loadConversation(this.handle.db, conversationId, actor.userId);
    if (!conv) throw new ApiError('NOT_FOUND');
    if (sideOf(conv, actor.userId) !== 'professional')
      throw new ApiError('ROLE_REQUIRED', { required_role: 'professional' });
    const [row] = (await this.handle.db.execute(sql`
      SELECT ${COLUMNS} FROM consultation_requests cr
       WHERE cr.conversation_id = ${conversationId} ORDER BY cr.created_at DESC LIMIT 1`)) as unknown as Row[];
    if (!row) throw new ApiError('NOT_FOUND');
    if (row.status === 'declined' || row.status === 'accepted')
      throw new ApiError('VALIDATION_FAILED', {
        fields: [{ path: 'action', rule: 'already_answered' }],
      });
    let window: ConsultationWindow;
    if (body.action === 'accept') {
      const w = row.windows[body.window_index];
      if (!w)
        throw new ApiError('VALIDATION_FAILED', {
          fields: [{ path: 'window_index', rule: 'no_such_window' }],
        });
      window = w;
    } else {
      window = body.window;
    }
    await this.conversations.send(actor, conversationId, {
      body: responseText(body.action, window),
      client_msg_id: randomUUID(),
    } as never);
    const status = body.action === 'accept' ? 'accepted' : 'proposed';
    const [updated] = (await this.handle.db.execute(sql`
      UPDATE consultation_requests
         SET status = ${status}, responded_at = now(),
             accepted_window = ${body.action === 'accept' ? JSON.stringify(window) : null}::jsonb
       WHERE id = ${row.id}
       RETURNING id, conversation_id, home_project_id, room_type, area_sqft, budget_band, timeline,
                 locality_id, pincode, mode, windows, note, status, accepted_window, created_at`)) as unknown as Row[];
    return consultationView(updated!, 'professional');
  }
}
