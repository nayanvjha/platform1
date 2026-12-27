import { Inject, Injectable } from '@nestjs/common';
import { firmRoleCan, FirmTodayKind, type FirmToday } from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { DB } from '../../infra/infra.module';
import { firmAccess } from './firm-access';
import { rowsOf } from './firms.service';
import { FeatureFlagsService } from '../settings/feature-flags.service';

const SHOWN = 100;
/** Rooms looked through: the ones touched last. A firm with more open rooms has a longer list than a day. */
const LOOKED_AT = 500;

interface RoomRow {
  room_id: string;
  job_id: string;
  job: string;
  client: string;
  updated_at: string | Date;
  /** The version in front, or null while there is only a brief. */
  current: number | null;
  proposed: number | null;
  proposed_at: string | Date | null;
  status: string | null;
  past: boolean;
  /** The last change asked for on that proposal's link. */
  note: string | null;
  asked_at: string | Date | null;
}

/** What a room waits for: a person of the firm, its client, or nobody. */
function waitsOn(r: RoomRow, proposals: boolean): FirmTodayKind | 'client' | null {
  if (r.current === null) return 'check_brief';
  if (!proposals) return null;
  if (r.proposed === null) return 'make_proposal';
  if (r.proposed !== r.current) return 'design_moved_on';
  if (r.status !== 'sent') return null;
  if (r.note !== null) return 'change_asked';
  return r.past ? 'proposal_expired' : 'client';
}

/**
 * The first thing a person of a firm sees. It is worked out from the rooms, the proposals and
 * the clients' answers each time and kept nowhere, so it can never disagree with them.
 */
@Injectable()
export class FirmTodayService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly flags: FeatureFlagsService,
  ) {}

  async today(actor: UserActor, firmId: string): Promise<FirmToday> {
    await this.flags.assertFirms();
    await this.flags.assertOn('lab_client_rooms');
    await this.flags.assertOn('lab_firm_today');
    const proposals = await this.flags.isOn('lab_proposal');
    return this.handle.db.transaction(async (tx) => {
      const { role } = await firmAccess(tx, actor.userId, firmId, 'firm.read');
      // Every action below changes a brief, a design or a price.
      if (!firmRoleCan(role, 'price.write')) return { items: [], with_clients: 0 };
      const rows = await rowsOf<RoomRow>(
        tx,
        sql`SELECT d.id AS room_id, d.job_id, j.title AS job, c.name AS client, d.updated_at,
                   (d.body->>'current')::int AS current, x.design_version AS proposed,
                   x.created_at AS proposed_at, e.status::text AS status,
                   coalesce(e.valid_until < (now() AT TIME ZONE 'Asia/Kolkata')::date, false) AS past,
                   a.note, a.created_at AS asked_at
              FROM intelligence_projects d
              JOIN projects j ON j.id = d.job_id AND j.firm_id = d.firm_id
                             AND j.status IN ('proposed', 'active')
              JOIN firm_clients c ON c.id = j.firm_client_id AND c.firm_id = d.firm_id
              LEFT JOIN LATERAL (
                SELECT project_id, version, design_version, created_at FROM firm_proposals p
                 WHERE p.firm_id = d.firm_id AND p.design_id = d.id
                 ORDER BY p.created_at DESC, p.version DESC LIMIT 1) x ON true
              LEFT JOIN project_estimates e ON e.project_id = x.project_id AND e.version = x.version
              LEFT JOIN LATERAL (
                SELECT note, created_at FROM firm_proposal_answers q
                 WHERE q.project_id = x.project_id AND q.version = x.version AND q.kind = 'change'
                 ORDER BY q.seq DESC LIMIT 1) a ON true
             WHERE d.firm_id = ${firmId}
             ORDER BY d.updated_at DESC, d.id LIMIT ${LOOKED_AT}`,
      );
      const items: FirmToday['items'] = [];
      let with_clients = 0;
      for (const r of rows) {
        const kind = waitsOn(r, proposals);
        if (kind === 'client') with_clients += 1;
        if (kind === null || kind === 'client') continue;
        const since =
          kind === 'change_asked'
            ? r.asked_at!
            : kind === 'proposal_expired'
              ? r.proposed_at!
              : r.updated_at;
        items.push({
          kind,
          job_id: r.job_id,
          room_id: r.room_id,
          job: r.job,
          client: r.client,
          note: kind === 'change_asked' ? r.note : null,
          since: new Date(since).toISOString(),
        });
      }
      const order = (k: FirmTodayKind) => FirmTodayKind.options.indexOf(k);
      // Within one kind, whoever has waited longest comes first.
      items.sort((a, b) => order(a.kind) - order(b.kind) || a.since.localeCompare(b.since));
      return { items: items.slice(0, SHOWN), with_clients };
    });
  }
}
