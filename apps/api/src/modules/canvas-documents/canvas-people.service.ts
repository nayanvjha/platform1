import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { CanvasAccessList, CanvasInvite, CanvasInviteCreate } from '@tatva/contracts';
import { blockedBetweenSql, professionalPublicSql, type DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import type { Runner } from '../conversations/conversation-views';
import { NTF } from '../notifications/catalogue';
import { NotificationService } from '../notifications/notification.service';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { CanvasDocumentsService } from './canvas-documents.service';
import { hashToken } from './canvas-collab.service';

const iso = (v: string | Date) => new Date(v).toISOString().replace(/\.\d{3}Z$/, '.000Z');
const firstName = (name: string | null | undefined) => name?.trim().split(/\s+/)[0] || null;

interface InviteRow {
  id: string;
  professional_id: string;
  name: string | null;
  role: 'viewer' | 'commenter';
  expires_at: string | Date;
}

/**
 * MB-07 (`mvx_moodboard_notes`): who can open one moodboard, and asking a professional to look at it.
 * The owner of the moodboard is the one who asks, so the asking is the approval. Only a professional on
 * the project's shortlist can be asked; they open that one moodboard to read or comment, never the
 * project, its other moodboards, its people or its files.
 */
@Injectable()
export class CanvasPeopleService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly docs: CanvasDocumentsService,
    private readonly features: FeatureFlagsService,
    private readonly notifications: NotificationService,
    private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.handle.db;
  }

  private async on(): Promise<void> {
    await this.docs.assertOn();
    await this.features.assertOn('mvx_moodboard_notes', () => new ApiError('FEATURE_OFF'));
    await this.features.assertOn('canvas_sharing', () => new ApiError('FEATURE_OFF'));
  }

  private async invites(runner: Runner, docId: string, shareId?: string): Promise<CanvasInvite[]> {
    const rows = (await runner.execute(sql`
      SELECT s.id, s.role, s.expires_at, pr.id AS professional_id,
             coalesce(nullif(pr.display_name, ''), u.name) AS name
        FROM canvas_shares s
        JOIN users u ON u.id = s.invitee_user_id AND u.deleted_at IS NULL
        JOIN professionals pr ON pr.user_id = u.id
       WHERE s.document_id = ${docId} AND s.revoked_at IS NULL AND s.expires_at > now()
         ${shareId ? sql`AND s.id = ${shareId}` : sql``}
       ORDER BY s.created_at DESC LIMIT 50`)) as unknown as InviteRow[];
    return rows.map((r) => ({
      id: r.id,
      professional_id: r.professional_id,
      name: r.name ?? 'Professional',
      role: r.role,
      expires_at: iso(r.expires_at),
    }));
  }

  async list(actor: UserActor, id: string): Promise<CanvasAccessList> {
    await this.on();
    // The project's own people only: someone asked to one moodboard does not see who else is there.
    const { doc, role } = await this.docs.access(this.db, actor.userId, id, 'view');
    const manage = role === 'owner';
    const [head] = (await this.db.execute(sql`
      SELECT u.id, u.name FROM users u
       WHERE u.id = coalesce((SELECT owner_user_id FROM home_projects WHERE id = ${doc.project_id}), ${doc.owner_user_id})`)) as unknown as {
      id: string;
      name: string | null;
    }[];
    const members = doc.project_id
      ? ((await this.db.execute(sql`
          SELECT m.id, m.user_id, m.role, m.status, u.name,
                 coalesce(m.invited_phone_last4, right(u.phone, 4)) AS last4
            FROM project_members m
            LEFT JOIN users u ON u.id = m.user_id
           WHERE m.project_id = ${doc.project_id}
             AND (m.status = 'active' ${manage ? sql`OR m.status = 'invited'` : sql``})
             AND (u.id IS NULL OR u.deleted_at IS NULL)
           ORDER BY m.created_at LIMIT 100`)) as unknown as {
          id: string;
          user_id: string | null;
          role: CanvasAccessList['members'][number]['role'];
          status: string;
          name: string | null;
          last4: string | null;
        }[])
      : [];
    const links = manage
      ? ((await this.db.execute(sql`
          SELECT id, role, created_at, expires_at FROM canvas_shares
           WHERE document_id = ${id} AND invitee_user_id IS NULL AND revoked_at IS NULL AND expires_at > now()
           ORDER BY created_at DESC LIMIT 50`)) as unknown as {
          id: string;
          role: 'viewer' | 'commenter';
          created_at: string | Date;
          expires_at: string | Date;
        }[])
      : [];
    const professionals = manage ? await this.invites(this.db, id) : [];
    const asked = new Set(professionals.map((p) => p.professional_id));
    const shortlist =
      manage && doc.project_id ? await this.askable(doc.project_id, actor.userId) : [];
    return {
      can_manage: manage,
      project_id: doc.project_id,
      members: [
        {
          member_id: null,
          first_name: firstName(head?.name),
          role: 'owner',
          you: head?.id === actor.userId,
          pending: false,
        },
        ...members.map((m) => ({
          member_id: m.id,
          // Named once they have joined; until then the owner sees the number they typed, as on the home.
          first_name:
            m.status !== 'invited'
              ? firstName(m.name)
              : m.last4
                ? `Number ending ${m.last4}`
                : null,
          role: m.role,
          you: m.user_id === actor.userId,
          pending: m.status === 'invited',
        })),
      ],
      professionals,
      links: links.map((l) => ({
        id: l.id,
        role: l.role,
        created_at: iso(l.created_at),
        expires_at: iso(l.expires_at),
      })),
      shortlist: shortlist
        .filter((p) => !asked.has(p.professional_id))
        .map(({ professional_id, name }) => ({ professional_id, name })),
    };
  }

  /** The shortlisted professionals who are public now and not blocked either way. */
  private async askable(projectId: string, me: string, professionalId?: string) {
    return (await this.db.execute(sql`
      SELECT pr.id AS professional_id, pr.user_id, coalesce(nullif(pr.display_name, ''), pu.name, 'Professional') AS name
        FROM project_shortlist s
        JOIN professionals pr ON pr.id = s.professional_id
        JOIN users pu ON pu.id = pr.user_id
        JOIN (SELECT ${me}::uuid AS id) viewer ON true
       WHERE s.home_project_id = ${projectId} AND pr.user_id <> ${me}
         ${professionalId ? sql`AND pr.id = ${professionalId}` : sql``}
         AND ${sql.raw(professionalPublicSql('pr', 'pu'))}
         AND NOT ${sql.raw(blockedBetweenSql('viewer.id', 'pu.id'))}
       ORDER BY s.created_at`)) as unknown as {
      professional_id: string;
      user_id: string;
      name: string;
    }[];
  }

  /** Asks one professional. Asked again while it is open: the same invitation, with the new role and end. */
  async invite(actor: UserActor, id: string, body: CanvasInviteCreate): Promise<CanvasInvite> {
    await this.on();
    const { doc } = await this.docs.access(this.db, actor.userId, id, 'owner');
    const [pro] = doc.project_id
      ? await this.askable(doc.project_id, actor.userId, body.professional_id)
      : [];
    // Not on the shortlist, not public, blocked: one answer, so it never says which.
    if (!pro) throw new ApiError('NOT_FOUND');
    return this.db.transaction(async (tx) => {
      const { doc: now } = await this.docs.access(tx, actor.userId, id, 'owner', true);
      // One that ran out leaves its place to the new one.
      await tx.execute(sql`
        UPDATE canvas_shares SET revoked_at = now()
         WHERE document_id = ${id} AND invitee_user_id = ${pro.user_id} AND revoked_at IS NULL AND expires_at <= now()`);
      const [row] = (await tx.execute(sql`
        INSERT INTO canvas_shares (document_id, token_hash, role, created_by, expires_at, invitee_user_id)
        VALUES (${id}, ${hashToken(randomBytes(32).toString('base64url'))}, ${body.role}, ${actor.userId},
                now() + make_interval(days => ${body.expires_in_days}), ${pro.user_id})
        ON CONFLICT (document_id, invitee_user_id) WHERE invitee_user_id IS NOT NULL AND revoked_at IS NULL
        DO UPDATE SET role = excluded.role, expires_at = excluded.expires_at
        RETURNING id, (xmax = 0) AS fresh`)) as unknown as { id: string; fresh: boolean }[];
      await this.audit.write(tx, {
        actor: { actorType: 'user', actorId: actor.userId },
        action: 'canvas.professional_invited',
        entityType: 'canvas_document',
        entityId: id,
        after: { share_id: row!.id, role: body.role, days: body.expires_in_days },
      });
      if (row!.fresh) {
        const [me] = (await tx.execute(
          sql`SELECT name FROM users WHERE id = ${actor.userId}`,
        )) as unknown as { name: string | null }[];
        await this.notifications.emit(tx, {
          userId: pro.user_id,
          copy: NTF.canvasInvite(firstName(me?.name) ?? 'Someone', now.title, body.role, id),
          entity: { type: 'canvas_document', id },
          dedupeKey: `canvasinvite:${row!.id}`,
          actorUserId: actor.userId,
        });
      }
      const [made] = await this.invites(tx, id, row!.id);
      return made!;
    });
  }
}
