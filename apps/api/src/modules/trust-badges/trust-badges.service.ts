import { Inject, Injectable } from '@nestjs/common';
import {
  BADGE_RULES,
  CARD_BADGE_LIMIT,
  evaluateBadges,
  TRUST_BADGE_CODES,
  type BadgeResult,
  type CardBadges,
  type MyBadges,
  type PublicBadges,
  type RevokeBadgeResult,
  type StaffBadges,
  type TrustBadge,
  type TrustBadgeCode,
} from '@tatva/contracts';
import { badgeFacts, professionalPublicSql, type DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { PendingQuery, Row } from 'postgres';
import type { Actor } from '../../common/access/access.guard';
import type { StaffActor, UserActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import { runnerOf } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { notBlockedSql } from '../discovery/blocked-sql';
import { FeatureFlagsService } from '../settings/feature-flags.service';

const iso = (v: string | Date) => new Date(v).toISOString().replace(/\.\d{3}Z$/, '.000Z');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** As many cards as one directory page can hold. */
const MAX_CARD_IDS = 50;

interface GrantRow {
  professional_id: string;
  badge: TrustBadgeCode;
  granted_at: string | Date;
  revoked_at: string | Date | null;
  revoke_reason: string | null;
  revoked_by_staff_id: string | null;
  held_until: string | Date | null;
}

/**
 * HZ-11: reading and revoking badges. A badge shows only while the job has granted it AND the
 * recorded facts still satisfy its rule, so one that stops being true is gone on the next read,
 * whatever the job's timing. Nothing here grants: that is the worker's job alone. 404 while
 * `mvx_trust_badges` is off.
 */
@Injectable()
export class TrustBadgesService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly flags: FeatureFlagsService,
    private readonly audit: AuditService,
  ) {}

  private async assertOn(): Promise<void> {
    if (!(await this.flags.isOn('mvx_trust_badges'))) throw new ApiError('NOT_FOUND');
  }

  private get run() {
    return runnerOf(this.handle.db);
  }

  private async grants(ids: readonly string[]): Promise<GrantRow[]> {
    if (ids.length === 0) return [];
    return (await this.handle.db.execute(sql`
      SELECT professional_id, badge, granted_at, revoked_at, revoke_reason, revoked_by_staff_id,
             held_until
        FROM professional_badges
       WHERE professional_id = ANY (string_to_array(${ids.join(',')}, ',')::uuid[])
         AND (revoked_at IS NULL OR held_until > now())`)) as unknown as GrantRow[];
  }

  /** Held badges per professional, in priority order. */
  private async held(ids: readonly string[]) {
    const facts = ids.length === 0 ? [] : await badgeFacts(this.run, ids);
    const grants = await this.grants(ids);
    return new Map(
      facts.map(({ professionalId, facts: f }) => {
        const results = evaluateBadges(f);
        const badges: TrustBadge[] = [];
        for (const r of results) {
          const grant = grants.find(
            (g) =>
              g.professional_id === professionalId && g.badge === r.code && g.revoked_at === null,
          );
          if (r.held && grant) badges.push(shown(r, grant.granted_at));
        }
        return [professionalId, { badges, results }] as const;
      }),
    );
  }

  /**
   * The professionals whose page facts this viewer can read: public (the published minimum included,
   * while its switch is on) and no block either way. `real` is false for a sample profile, which
   * never shows a badge: nobody was checked.
   */
  private async listed(
    where: (s: DbHandle['sql']) => PendingQuery<Row[]>,
    viewer: Actor | undefined,
  ): Promise<{ id: string; real: boolean }[]> {
    const s = this.handle.sql;
    return s<{ id: string; real: boolean }[]>`
      SELECT pr.id, NOT pr.is_sample AS real FROM professionals pr JOIN users u ON u.id = pr.user_id
       WHERE ${where(s)} AND ${s.unsafe(professionalPublicSql('pr', 'u'))}
         AND ${notBlockedSql(s, viewer, 'pr.user_id')}`;
  }

  async publicBadges(slug: string, viewer?: Actor): Promise<PublicBadges> {
    await this.assertOn();
    const [pro] = await this.listed((s) => s`pr.slug = ${slug}`, viewer);
    if (!pro) throw new ApiError('NOT_FOUND');
    const { id, real } = pro;
    if (!real) return { badges: [] };
    return { badges: (await this.held([id])).get(id)?.badges ?? [] };
  }

  async cards(raw: string, viewer?: Actor): Promise<CardBadges> {
    await this.assertOn();
    const ids = [...new Set(raw.split(',').filter((v) => UUID.test(v)))].slice(0, MAX_CARD_IDS);
    if (ids.length === 0) return { items: [] };
    const shownIds = await this.listed(
      (s) => s`pr.id = ANY (string_to_array(${ids.join(',')}, ',')::uuid[])`,
      viewer,
    );
    const held = await this.held(shownIds.filter((p) => p.real).map((p) => p.id));
    return {
      items: shownIds.map(({ id }) => ({
        professional_id: id,
        badges: (held.get(id)?.badges ?? []).slice(0, CARD_BADGE_LIMIT),
      })),
    };
  }

  /** FR-4: the professional's own view: held, how to earn the rest, and what staff removed. */
  async mine(actor: UserActor): Promise<MyBadges> {
    await this.assertOn();
    const [row] = (await this.handle.db.execute(sql`
      SELECT id FROM professionals
       WHERE user_id = ${actor.userId} AND deleted_at IS NULL`)) as unknown as { id: string }[];
    if (!row) throw new ApiError('NOT_FOUND');
    const mine = (await this.held([row.id])).get(row.id);
    // Suspended or being deleted: no facts, so nothing held and nothing to earn.
    if (!mine) return { held: [], to_earn: [], removed: [] };
    const removed = (await this.grants([row.id])).filter(
      (g) => g.revoked_by_staff_id !== null && g.held_until !== null,
    );
    const blocked = new Set(removed.map((g) => g.badge));
    const have = new Set(mine.badges.map((b) => b.code));
    return {
      held: mine.badges,
      to_earn: mine.results
        .filter((r) => !have.has(r.code) && !blocked.has(r.code))
        .map((r) => ({
          code: r.code,
          label: r.label,
          // The facts are met and the daily pass has not run yet.
          how: r.held ? 'Met. Added at the next daily check.' : r.how,
        })),
      removed: removed.map((g) => ({
        code: g.badge,
        label: mine.results.find((r) => r.code === g.badge)!.label,
        reason: g.revoke_reason ?? '',
        held_until: iso(g.held_until!),
      })),
    };
  }

  /** Every grant of one professional, for the console record. */
  async history(professionalId: string): Promise<StaffBadges> {
    await this.assertOn();
    const rows = (await this.handle.db.execute(sql`
      SELECT badge, granted_at, revoked_at, revoke_reason, held_until
        FROM professional_badges WHERE professional_id = ${professionalId}
       ORDER BY granted_at DESC, badge`)) as unknown as GrantRow[];
    const [facts] = await badgeFacts(this.run, [professionalId]);
    const labels = new Map(facts ? evaluateBadges(facts.facts).map((r) => [r.code, r.label]) : []);
    return {
      items: rows.map((g) => ({
        code: g.badge,
        label: labels.get(g.badge) ?? g.badge,
        granted_at: iso(g.granted_at),
        revoked_at: g.revoked_at === null ? null : iso(g.revoked_at),
        revoke_reason: g.revoke_reason,
        held_until: g.held_until === null ? null : iso(g.held_until),
      })),
    };
  }

  /** FR-5: staff take a badge away, with a reason and a 30 day hold. There is no way to grant. */
  async revoke(
    staff: StaffActor,
    professionalId: string,
    code: string,
    reason: string,
  ): Promise<RevokeBadgeResult> {
    await this.assertOn();
    const badge = TRUST_BADGE_CODES.find((c) => c === code);
    if (!badge) throw new ApiError('VALIDATION_FAILED', { fields: [{ path: 'badge' }] });
    return this.handle.db.transaction(async (tx) => {
      const [row] = (await tx.execute(sql`
        UPDATE professional_badges
           SET revoked_at = now(), revoke_reason = ${reason.slice(0, 500)},
               revoked_by_staff_id = ${staff.staffId},
               held_until = now() + make_interval(days => ${BADGE_RULES.holdDays})
         WHERE professional_id = ${professionalId} AND badge = ${badge} AND revoked_at IS NULL
        RETURNING held_until`)) as unknown as { held_until: string | Date }[];
      if (!row) throw new ApiError('INVALID_STATE', { reason: 'not_held' });
      await this.audit.write(tx, {
        actor: { actorType: 'staff', actorId: staff.staffId, reason },
        action: 'professional.badge_revoke',
        entityType: 'professional',
        entityId: professionalId,
        before: { badge },
        after: { badge, held_until: iso(row.held_until) },
      });
      return { code: badge, held_until: iso(row.held_until) };
    });
  }
}

const shown = (r: BadgeResult, grantedAt: string | Date): TrustBadge => ({
  code: r.code,
  label: r.label,
  meaning: r.meaning,
  basis: r.basis,
  granted_at: iso(grantedAt),
});
