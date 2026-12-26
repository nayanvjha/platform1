import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  ME_HOME_MORE_LIMITS,
  type MeHomeBrief,
  type MeHomeMore,
  type ProfessionalCard,
} from '@tatva/contracts';
import { blockedBetweenSql, professionalPublicSql, type DbHandle } from '@tatva/db';
import type { Storage } from '@tatva/storage';
import type { UserActor } from '../../common/access/current-user.decorator';
import { DB, STORAGE } from '../../infra/infra.module';
import { isoSql, loadCards } from '../discovery/cards';
import { ApprovalInboxService } from '../project-record/approval-inbox.service';
import { FeatureFlagsService } from '../settings/feature-flags.service';

type Read<T> = { status: 'ok'; value: T } | { status: 'failed' };

/**
 * 088 and 016: `GET /me/home/more`, the parts of the professional's Home that installed builds do
 * not know (`MeHome` is parsed strictly there). Read only, and each block stands alone as on
 * `GET /me/home`: one whose source throws is `failed`, one whose switch is off is `off`.
 */
@Injectable()
export class MeHomeMoreService {
  private readonly logger = new Logger(MeHomeMoreService.name);

  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    @Inject(STORAGE) private readonly storage: Storage,
    private readonly features: FeatureFlagsService,
    private readonly approvals: ApprovalInboxService,
  ) {}

  async more(actor: UserActor): Promise<MeHomeMore> {
    const me = actor.userId;
    const spineOn = await this.features.isOn('project_spine');
    const [sent, briefs, people] = await Promise.all([
      this.read('sent', () => this.approvals.openRequests(actor)),
      this.read('briefs', () => this.briefRows(me)),
      spineOn ? this.read('people', () => this.professionals(me)) : { status: 'off' as const },
    ]);
    return {
      // The same list as `GET /me/approvals` `open`, so this count and that page cannot differ.
      sent:
        sent.status !== 'ok'
          ? sent
          : sent.value === null
            ? { status: 'off' }
            : {
                status: 'ok',
                items: sent.value.slice(0, ME_HOME_MORE_LIMITS.sent),
                total: sent.value.length,
              },
      briefs: briefs.status === 'ok' ? { status: 'ok', ...briefs.value } : briefs,
      professionals: people.status === 'ok' ? { status: 'ok', items: people.value } : people,
    };
  }

  /** One source; a failure is logged by source name only (no ids, no personal data). */
  private async read<T>(source: string, load: () => Promise<T>): Promise<Read<T>> {
    try {
      return { status: 'ok', value: await load() };
    } catch (err) {
      this.logger.warn(
        { source, error: err instanceof Error ? err.name : 'unknown' },
        'me home more source failed',
      );
      return { status: 'failed' };
    }
  }

  /**
   * 088 V10 "Briefs to read": projects homeowners shared with an enquiry that the professional has
   * not opened the thread for since, newest first. "Read" is the thread's own read marker, as the
   * unread count uses. The same people as the share's page: never across a block, never a hidden
   * message, and only while the enquiry is open.
   */
  private async briefRows(me: string): Promise<{ items: MeHomeBrief[]; total: number }> {
    const sql = this.handle.sql;
    const rows = await sql<
      {
        id: string;
        conversation_id: string;
        project_name: string;
        name: string | null;
        has_brief: boolean;
        shared_at: string;
        total: number;
      }[]
    >`
      SELECT s.id, s.conversation_id, s.project_name, hu.name, s.brief IS NOT NULL AS has_brief,
             ${sql.unsafe(isoSql('s.shared_at'))} AS shared_at, count(*) OVER ()::int AS total
        FROM enquiry_project_shares s
        JOIN conversations c ON c.id = s.conversation_id
        JOIN professionals pr ON pr.id = c.professional_id
        JOIN users hu ON hu.id = s.shared_by
        JOIN messages m ON m.conversation_id = c.id AND m.kind::text = 'project_share'
                       AND m.card->>'share_id' = s.id::text
        LEFT JOIN messages mk ON mk.id = c.professional_last_read_message_id
       WHERE pr.user_id = ${me} AND c.status IN ('new', 'active') AND hu.status = 'active'
         AND m.moderation_hidden_at IS NULL
         AND (mk.id IS NULL OR (m.created_at, m.id) > (mk.created_at, mk.id))
         AND NOT ${sql.unsafe(blockedBetweenSql('c.homeowner_user_id', 'pr.user_id'))}
       ORDER BY s.shared_at DESC, s.id DESC
       LIMIT ${ME_HOME_MORE_LIMITS.briefs}`;
    return {
      total: rows[0]?.total ?? 0,
      items: rows.map((r) => ({
        share_id: r.id,
        conversation_id: r.conversation_id,
        project_name: r.project_name,
        homeowner_first_name: r.name?.trim().split(/\s+/)[0]?.slice(0, 60) || null,
        has_brief: r.has_brief,
        shared_at: r.shared_at,
      })),
    };
  }

  /**
   * 016 V6 "Work with professionals": the other professionals on the home projects the caller is
   * on, newest first. Two records say so, both already shown to every member of that project
   * (`/people`, `/jobs`): an active member with the professional role, and the professional of a
   * linked job. Only someone with a public profile is listed, from the public card alone, so this
   * names nobody Discover does not. Never the caller, and nobody across a block.
   */
  private async professionals(me: string): Promise<ProfessionalCard[]> {
    const sql = this.handle.sql;
    const rows = await sql<{ id: string }[]>`
      WITH mine AS (
        SELECT hp.id FROM home_projects hp
         WHERE hp.deleted_at IS NULL AND hp.archived_at IS NULL
           AND (hp.owner_user_id = ${me}
                OR EXISTS (SELECT 1 FROM project_members m
                            WHERE m.project_id = hp.id AND m.user_id = ${me}
                              AND m.status = 'active'))),
      met AS (
        SELECT pr.id, m.created_at AS at
          FROM project_members m
          JOIN professionals pr ON pr.user_id = m.user_id
         WHERE m.project_id IN (SELECT id FROM mine) AND m.role = 'professional'
           AND m.status = 'active'
        UNION ALL
        SELECT j.professional_id, j.updated_at
          FROM projects j
         WHERE j.home_project_id IN (SELECT id FROM mine) AND j.status <> 'cancelled')
      SELECT pr.id
        FROM met
        JOIN professionals pr ON pr.id = met.id
        JOIN users u ON u.id = pr.user_id
        JOIN users viewer ON viewer.id = ${me}
       WHERE pr.user_id <> viewer.id
         AND ${sql.unsafe(professionalPublicSql('pr', 'u'))}
         AND NOT ${sql.unsafe(blockedBetweenSql('viewer.id', 'pr.user_id'))}
       GROUP BY pr.id
       ORDER BY max(met.at) DESC, pr.id
       LIMIT ${ME_HOME_MORE_LIMITS.professionals}`;
    return loadCards(
      sql,
      this.storage,
      rows.map((r) => r.id),
      me,
    );
  }
}
