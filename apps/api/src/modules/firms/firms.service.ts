import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  FIRM_ROLE_MANAGES,
  firmRoleCan,
  stateCodeFromGstin,
  type Firm,
  type FirmClient,
  type FirmClientList,
  type FirmClientPut,
  type FirmCreate,
  type FirmDetails,
  type FirmList,
  type FirmMember,
  type FirmMemberInvite,
  type FirmMemberList,
  type FirmMemberPatch,
  type FirmRole,
  type RateLibrary,
} from '@tatva/contracts';
import { screenText } from '@tatva/core';
import { blockedBetweenSql, type DbHandle } from '@tatva/db';
import { sql, type SQL } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import { ApiError } from '../../common/errors/api-error';
import { enterScope } from '../../common/firm-scope';
import { DB } from '../../infra/infra.module';
import { OtpService } from '../auth/otp.service';
import { type Runner } from '../conversations/conversation-views';
import { money, QuoteLibraryService } from '../quotation-studio/library.service';
import { firmRatesNow, percentOf } from '../quotation-studio/firm-rates';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { firmAccess, type FirmAccess } from './firm-access';

type Tx = Parameters<Parameters<DbHandle['db']['transaction']>[0]>[0];

const FIRMS_STARTED_MAX = 5;
const MEMBERS_MAX = 50;
const CLIENTS_SHOWN = 500;
const INVITE_DAYS = 30;

export const firstName = (name: string | null | undefined): string | null =>
  name?.trim().split(/\s+/)[0] || null;

export async function rowsOf<T>(run: Runner, query: SQL): Promise<T[]> {
  return (await run.execute(query)) as unknown as T[];
}

export const invalid = (path: string, rule: string) =>
  new ApiError('VALIDATION_FAILED', { issues: [{ path, rule }] });

export function screen(...texts: (string | null | undefined)[]): void {
  for (const t of texts) if (t && screenText(t) !== null) throw new ApiError('BLOCKED_TEXT');
}

/** Invitations `m` whose sender and `userId` have no block between them, either way. */
const notBlockedBy = (userId: string) =>
  sql`NOT EXISTS (SELECT 1 FROM users me WHERE me.id = ${userId}
                   AND ${sql.raw(blockedBetweenSql('m.invited_by_user_id', 'me.id'))})`;

/**
 * The firm's rate version in use, beside a linked professional's rates. A rate file has no
 * rooms, so its one room has no name. The rates are before GST.
 */
function ownRates(now: Awaited<ReturnType<typeof firmRatesNow>>): RateLibrary['project_types'] {
  if (!now || now.ended) return [];
  const node = { id: now.book.id, sort_order: 0, archived: false };
  const items = now.rows.map((r, i) => ({
    id: r.id,
    category: r.category,
    name: r.name,
    description: r.spec,
    pricing_method: 'unit' as const,
    unit: r.unit,
    rate_paise: Number(r.rate_paise),
    rate: money(r.rate_paise),
    tax_treatment: r.tax_treatment,
    tax_rate_percent: percentOf(r),
    material_spec: r.spec,
    labour_spec: '',
    sort_order: i,
    archived: false,
  }));
  return [
    {
      ...node,
      name: `Your rate file, version ${now.book.version}`,
      rooms: [{ ...node, name: '', items }],
    },
  ];
}

interface ClientRow {
  id: string;
  name: string;
  contact_kind: 'phone' | 'email' | null;
  contact_value: string | null;
  note: string;
  jobs: number;
  erased_at: string | Date | null;
}

interface MemberRow {
  id: string;
  user_id: string | null;
  role: FirmRole;
  status: 'invited' | 'active';
  invited_phone_last4: string | null;
  name: string | null;
}

/**
 * A firm, its staff and its private clients. Every read and write goes through
 * `firmAccess`. Nothing here writes a client's name, contact or note, or a phone number, to a log,
 * an event or an audit entry; and nothing here sends a message, to staff or to a client.
 */
@Injectable()
export class FirmsService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly flags: FeatureFlagsService,
    private readonly otp: OtpService,
    private readonly library: QuoteLibraryService,
    private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.handle.db;
  }

  /** 404 unless `features.lab_firms` is on and the database login is held by the row rules. */
  assertOn(): Promise<void> {
    return this.flags.assertFirms();
  }

  private write(
    tx: Tx,
    actor: UserActor,
    firmId: string,
    action: string,
    after: Record<string, unknown> = {},
  ): Promise<void> {
    return this.audit.write(tx, {
      actor: { actorType: 'user', actorId: actor.userId },
      action,
      entityType: 'firm',
      entityId: firmId,
      after,
    });
  }

  // -- the firm -------------------------------------------------------------------------------

  /** The caller's firms, and the invitations waiting for the number they signed in with. */
  async list(actor: UserActor): Promise<FirmList> {
    await this.assertOn();
    const hash = await this.myPhoneHash(this.db, actor);
    await enterScope(this.db, { userId: actor.userId, ...(hash ? { inviteHash: hash } : {}) });
    const firms = await rowsOf<FirmList['firms'][number]>(
      this.db,
      sql`SELECT f.id, f.business_name AS name, m.role
            FROM firm_members m JOIN firms f ON f.id = m.firm_id
           WHERE m.user_id = ${actor.userId} AND m.status = 'active'
           ORDER BY f.business_name, f.id`,
    );
    const invites = hash
      ? await rowsOf<{ id: string; firm_name: string; role: FirmRole; by: string | null }>(
          this.db,
          sql`SELECT m.id, f.business_name AS firm_name, m.role, u.name AS by
                FROM firm_members m JOIN firms f ON f.id = m.firm_id
                LEFT JOIN users u ON u.id = m.invited_by_user_id AND u.deleted_at IS NULL
               WHERE m.invited_phone_hash = ${hash} AND m.status = 'invited'
                 AND ${notBlockedBy(actor.userId)}
                 AND m.created_at > now() - make_interval(days => ${INVITE_DAYS}::int)
               ORDER BY m.created_at DESC LIMIT 50`,
        )
      : [];
    return {
      firms: firms.map((f) => ({ id: f.id, name: f.name, role: f.role })),
      invites: invites.map(({ by, ...i }) => ({ ...i, invited_by: firstName(by) })),
    };
  }

  private async myPhoneHash(run: Runner, actor: UserActor): Promise<string | null> {
    const [me] = await rowsOf<{ phone: string | null }>(
      run,
      sql`SELECT phone FROM users WHERE id = ${actor.userId} AND deleted_at IS NULL`,
    );
    return me?.phone ? this.otp.phoneHash(me.phone) : null;
  }

  /**
   * Starts a firm with the caller as its owner. When they have a professional profile that no firm
   * uses yet, the firm is linked to it: its business details are copied once and its rate library
   * can be used in the firm's quotes.
   */
  async create(actor: UserActor, body: FirmCreate): Promise<Firm> {
    await this.assertOn();
    screen(body.business_name);
    const id = randomUUID();
    await enterScope(this.db, { userId: actor.userId });
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`SELECT 1 FROM users WHERE id = ${actor.userId} FOR UPDATE`);
      const [count] = await rowsOf<{ n: number }>(
        tx,
        sql`SELECT tatva_firms_started(${actor.userId}) AS n`,
      );
      if (Number(count!.n) >= FIRMS_STARTED_MAX)
        throw new ApiError('PROJECT_STATE', { reason: 'too_many_firms', max: FIRMS_STARTED_MAX });
      // The id is made here: the new row can be read only once its first member stands beside it.
      await tx.execute(sql`
            INSERT INTO firms (id, professional_id, business_name, address, state_code, gstin, phone,
                               email, number_prefix, default_terms, payment_instructions,
                               created_by_user_id)
            SELECT ${id}::uuid, pr.id, ${body.business_name}, coalesce(q.address, ''), q.state_code, q.gstin,
                   q.phone, q.email, coalesce(q.number_prefix, 'QT'), coalesce(q.default_terms, ''),
                   coalesce(q.payment_instructions, ''), ${actor.userId}
              FROM (SELECT 1) one
              LEFT JOIN professionals pr
                ON pr.user_id = ${actor.userId} AND pr.deleted_at IS NULL
               AND NOT tatva_professional_has_firm(pr.id)
              LEFT JOIN pro_quote_profiles q ON q.professional_id = pr.id`);
      await tx.execute(sql`
        INSERT INTO firm_members (firm_id, user_id, role, status, responded_at)
        VALUES (${id}, ${actor.userId}, 'owner', 'active', now())`);
      await this.write(tx, actor, id, 'firm.create');
    });
    return this.get(actor, id);
  }

  async get(actor: UserActor, firmId: string): Promise<Firm> {
    await this.assertOn();
    const access = await firmAccess(this.db, actor.userId, firmId, 'firm.read');
    const [details] = await rowsOf<FirmDetails>(
      this.db,
      sql`SELECT business_name, address, state_code, gstin, phone, email, number_prefix,
                 default_terms, payment_instructions
            FROM firms WHERE id = ${firmId}`,
    );
    return {
      id: access.firm_id,
      name: access.name,
      role: access.role,
      details: firmRoleCan(access.role, 'price.read') ? { ...details! } : null,
      has_rates: access.professional_id !== null,
    };
  }

  async putDetails(actor: UserActor, firmId: string, body: FirmDetails): Promise<Firm> {
    await this.assertOn();
    screen(body.business_name, body.address, body.default_terms, body.payment_instructions);
    let state = body.state_code;
    if (body.gstin !== null) {
      state = stateCodeFromGstin(body.gstin);
      if (state === null) throw invalid('$.gstin', 'gstin_unknown_state');
    }
    await this.db.transaction(async (tx) => {
      await firmAccess(tx, actor.userId, firmId, 'firm.edit', true);
      await tx.execute(sql`
        UPDATE firms
           SET business_name = ${body.business_name}, address = ${body.address},
               state_code = ${state}, gstin = ${body.gstin}, phone = ${body.phone},
               email = ${body.email}, number_prefix = ${body.number_prefix},
               default_terms = ${body.default_terms},
               payment_instructions = ${body.payment_instructions}
         WHERE id = ${firmId}`);
      await this.write(tx, actor, firmId, 'firm.details_update');
    });
    return this.get(actor, firmId);
  }

  /** The linked professional's rates, read only here: they are changed on that person's own page. */
  async rates(actor: UserActor, firmId: string): Promise<RateLibrary> {
    await this.assertOn();
    return this.db.transaction(async (tx) => {
      const access = await firmAccess(tx, actor.userId, firmId, 'price.write');
      const { project_types } = access.professional_id
        ? await this.library.libraryOf(tx, access.professional_id)
        : { project_types: [] };
      const own = (await this.flags.isOn('lab_firm_rates')) ? await firmRatesNow(tx, firmId) : null;
      return { project_types: [...ownRates(own), ...project_types] };
    });
  }

  // -- staff ----------------------------------------------------------------------------------

  async members(actor: UserActor, firmId: string): Promise<FirmMemberList> {
    await this.assertOn();
    const access = await firmAccess(this.db, actor.userId, firmId, 'firm.read');
    return { data: await this.memberRows(this.db, actor, access) };
  }

  private async memberRows(
    run: Runner,
    actor: UserActor,
    access: FirmAccess,
    only?: string,
  ): Promise<FirmMember[]> {
    const manages = firmRoleCan(access.role, 'staff.manage');
    const rows = await rowsOf<MemberRow>(
      run,
      sql`SELECT m.id, m.user_id, m.role, m.status, m.invited_phone_last4, u.name
            FROM firm_members m LEFT JOIN users u ON u.id = m.user_id
           WHERE m.firm_id = ${access.firm_id}
             AND ${manages ? sql`m.status IN ('invited', 'active')` : sql`m.status = 'active'`}
             ${only ? sql`AND m.id = ${only}` : sql``}
           ORDER BY m.status, array_position(
             ARRAY['owner', 'manager', 'estimator', 'designer', 'viewer'], m.role), m.created_at`,
    );
    return rows.map((r) => ({
      id: r.id,
      // An invited number says nothing about whether it has an account, or whose it is.
      name: r.status === 'active' ? (firstName(r.name) ?? 'Tatva member') : null,
      phone_last4: r.status === 'invited' ? r.invited_phone_last4 : null,
      role: r.role,
      status: r.status,
      is_you: r.user_id === actor.userId,
    }));
  }

  /**
   * Invites a phone number. Only its hash and last four digits are kept, and no message is sent:
   * the invitation waits on that person's own firm page. The answer never says whether the number
   * has an account.
   */
  async invite(actor: UserActor, firmId: string, body: FirmMemberInvite): Promise<FirmMember> {
    await this.assertOn();
    const phone = this.otp.normalise(body.phone);
    const hash = this.otp.phoneHash(phone);
    return this.db.transaction(async (tx) => {
      const access = await firmAccess(tx, actor.userId, firmId, 'staff.manage', true);
      if (!FIRM_ROLE_MANAGES[access.role].includes(body.role)) throw new ApiError('FORBIDDEN');
      if ((await this.myPhoneHash(tx, actor)) === hash)
        throw new ApiError('PLAN_INVITE_OWN_NUMBER');
      // An invitation nobody answered in time no longer holds its place.
      await tx.execute(sql`
        UPDATE firm_members SET status = 'removed', ended_at = now()
         WHERE firm_id = ${firmId} AND status = 'invited'
           AND created_at <= now() - make_interval(days => ${INVITE_DAYS}::int)`);
      const [count] = await rowsOf<{ n: number }>(
        tx,
        sql`SELECT count(*)::int AS n FROM firm_members
             WHERE firm_id = ${firmId} AND status IN ('invited', 'active')`,
      );
      if (Number(count!.n) >= MEMBERS_MAX)
        throw new ApiError('MEMBER_LIMIT_REACHED', { limit: MEMBERS_MAX });
      const [found] = await rowsOf<{ id: string }>(
        tx,
        sql`SELECT id FROM users WHERE phone = ${phone} AND deleted_at IS NULL LIMIT 1`,
      );
      const [existing] = await rowsOf(
        tx,
        sql`SELECT 1 FROM firm_members
             WHERE firm_id = ${firmId}
               AND ((status = 'invited' AND invited_phone_hash = ${hash})
                    OR (status = 'active' AND user_id = ${found?.id ?? null}::uuid)) LIMIT 1`,
      );
      if (existing) throw new ApiError('PLAN_MEMBER_EXISTS');
      const [made] = await rowsOf<{ id: string }>(
        tx,
        sql`INSERT INTO firm_members (firm_id, invited_phone_hash, invited_phone_last4, role,
                                      invited_by_user_id)
            VALUES (${firmId}, ${hash}, ${phone.slice(-4)}, ${body.role}, ${actor.userId})
            RETURNING id`,
      );
      await this.write(tx, actor, firmId, 'firm_member.invite', {
        member_id: made!.id,
        role: body.role,
      });
      return (await this.memberRows(tx, actor, access, made!.id))[0]!;
    });
  }

  /** The invited person joins, or says no. Only the number that was invited can answer. */
  async respond(actor: UserActor, memberId: string, accept: boolean): Promise<FirmList> {
    await this.assertOn();
    await this.db.transaction(async (tx) => {
      const hash = await this.myPhoneHash(tx, actor);
      await enterScope(tx, { userId: actor.userId, ...(hash ? { inviteHash: hash } : {}) });
      const [row] = await rowsOf<{ firm_id: string; role: FirmRole }>(
        tx,
        sql`UPDATE firm_members m
               SET user_id = ${actor.userId}, status = ${accept ? 'active' : 'declined'},
                   responded_at = now(), invited_phone_hash = NULL, invited_phone_last4 = NULL
             WHERE m.id = ${memberId} AND m.status = 'invited' AND m.invited_phone_hash = ${hash}
               AND ${notBlockedBy(actor.userId)}
               AND m.created_at > now() - make_interval(days => ${INVITE_DAYS}::int)
               AND NOT EXISTS (SELECT 1 FROM firm_members o
                                WHERE o.firm_id = m.firm_id AND o.user_id = ${actor.userId}
                                  AND o.status IN ('invited', 'active'))
             RETURNING m.firm_id, m.role`,
      );
      if (!row) throw new ApiError('NOT_FOUND');
      await this.write(
        tx,
        actor,
        row.firm_id,
        accept ? 'firm_member.accept' : 'firm_member.decline',
        { member_id: memberId, role: row.role },
      );
    });
    return this.list(actor);
  }

  private async target(tx: Tx, firmId: string, memberId: string) {
    const [row] = await rowsOf<{
      user_id: string | null;
      role: FirmRole;
      status: string;
      professional: boolean;
    }>(
      tx,
      sql`SELECT m.user_id, m.role, m.status,
                 EXISTS (SELECT 1 FROM firms f JOIN professionals pr ON pr.id = f.professional_id
                          WHERE f.id = m.firm_id AND pr.user_id = m.user_id) AS professional
            FROM firm_members m
           WHERE m.id = ${memberId} AND m.firm_id = ${firmId}
             AND m.status IN ('invited', 'active') FOR UPDATE`,
    );
    if (!row) throw new ApiError('NOT_FOUND');
    return row;
  }

  /** The firm row is locked by the caller, so two of these at once cannot both pass. */
  private async assertNotLastOwner(tx: Tx, firmId: string, memberId: string): Promise<void> {
    const [other] = await rowsOf(
      tx,
      sql`SELECT 1 FROM firm_members WHERE firm_id = ${firmId} AND id <> ${memberId}
             AND role = 'owner' AND status = 'active' LIMIT 1`,
    );
    if (!other) throw new ApiError('PROJECT_STATE', { reason: 'last_owner' });
  }

  async setRole(
    actor: UserActor,
    firmId: string,
    memberId: string,
    body: FirmMemberPatch,
  ): Promise<FirmMember> {
    await this.assertOn();
    return this.db.transaction(async (tx) => {
      const access = await firmAccess(tx, actor.userId, firmId, 'staff.manage', true);
      const row = await this.target(tx, firmId, memberId);
      const mine = row.user_id === actor.userId;
      const may = FIRM_ROLE_MANAGES[access.role];
      // Someone else's role: both the old and the new one are below the caller's. One's own: only down.
      if (!may.includes(body.role) || (!mine && !may.includes(row.role)))
        throw new ApiError('FORBIDDEN');
      if (row.role === 'owner' && row.status === 'active' && body.role !== 'owner')
        await this.assertNotLastOwner(tx, firmId, memberId);
      await tx.execute(sql`UPDATE firm_members SET role = ${body.role} WHERE id = ${memberId}`);
      await this.write(tx, actor, firmId, 'firm_member.role', {
        member_id: memberId,
        from: row.role,
        to: body.role,
      });
      const seen = mine ? { ...access, role: body.role } : access;
      return (await this.memberRows(tx, actor, seen, memberId))[0]!;
    });
  }

  /**
   * A person leaves, or is taken out by someone who manages their role. Access ends with this row;
   * the firm's clients, jobs, plans and quotes stay. The rates of a linked professional go with
   * them, because they are theirs.
   */
  async endMember(actor: UserActor, firmId: string, memberId: string): Promise<void> {
    await this.assertOn();
    await this.db.transaction(async (tx) => {
      const access = await firmAccess(tx, actor.userId, firmId, 'firm.read', true);
      const row = await this.target(tx, firmId, memberId);
      const mine = row.user_id === actor.userId;
      if (!mine && !FIRM_ROLE_MANAGES[access.role].includes(row.role))
        throw new ApiError('FORBIDDEN');
      if (row.role === 'owner' && row.status === 'active')
        await this.assertNotLastOwner(tx, firmId, memberId);
      // First: a person who leaves can no longer change the firm once their own row has ended.
      if (row.professional && row.status === 'active')
        await tx.execute(sql`UPDATE firms SET professional_id = NULL WHERE id = ${firmId}`);
      await tx.execute(sql`
        UPDATE firm_members SET status = ${mine ? 'left' : 'removed'}, ended_at = now()
         WHERE id = ${memberId}`);
      await this.write(tx, actor, firmId, mine ? 'firm_member.leave' : 'firm_member.remove', {
        member_id: memberId,
        role: row.role,
      });
    });
  }

  // -- private clients ------------------------------------------------------------------------

  private clientOut(r: ClientRow, role: FirmRole): FirmClient {
    return {
      id: r.id,
      name: r.name,
      ...(firmRoleCan(role, 'client.contact')
        ? {
            contact:
              r.contact_kind && r.contact_value
                ? { kind: r.contact_kind, value: r.contact_value }
                : null,
            note: r.note,
          }
        : {}),
      jobs: Number(r.jobs),
      removed: r.erased_at !== null,
    };
  }

  private clientRows(run: Runner, firmId: string, only?: string): Promise<ClientRow[]> {
    return rowsOf<ClientRow>(
      run,
      sql`SELECT c.id, c.name, c.contact_kind, c.contact_value, c.note, c.erased_at,
                 (SELECT count(*)::int FROM projects p WHERE p.firm_client_id = c.id) AS jobs
            FROM firm_clients c
           WHERE c.firm_id = ${firmId} ${only ? sql`AND c.id = ${only}` : sql`AND c.erased_at IS NULL`}
           ORDER BY c.updated_at DESC, c.id LIMIT ${CLIENTS_SHOWN}`,
    );
  }

  async clients(actor: UserActor, firmId: string): Promise<FirmClientList> {
    await this.assertOn();
    const { role } = await firmAccess(this.db, actor.userId, firmId, 'job.read');
    return { data: (await this.clientRows(this.db, firmId)).map((r) => this.clientOut(r, role)) };
  }

  async putClient(
    actor: UserActor,
    firmId: string,
    clientId: string | null,
    body: FirmClientPut,
  ): Promise<FirmClient> {
    await this.assertOn();
    screen(body.name, body.note);
    return this.db.transaction(async (tx) => {
      const { role } = await firmAccess(tx, actor.userId, firmId, 'client.write');
      const kind = body.contact?.kind ?? null;
      const value = body.contact?.value ?? null;
      const [row] = await rowsOf<{ id: string }>(
        tx,
        clientId
          ? sql`UPDATE firm_clients
                   SET name = ${body.name}, contact_kind = ${kind}, contact_value = ${value},
                       note = ${body.note}
                 WHERE id = ${clientId} AND firm_id = ${firmId} AND erased_at IS NULL RETURNING id`
          : sql`INSERT INTO firm_clients (firm_id, name, contact_kind, contact_value, note)
                VALUES (${firmId}, ${body.name}, ${kind}, ${value}, ${body.note}) RETURNING id`,
      );
      if (!row) throw new ApiError('NOT_FOUND');
      await this.write(tx, actor, firmId, clientId ? 'firm_client.update' : 'firm_client.create', {
        client_id: row.id,
      });
      return this.clientOut((await this.clientRows(tx, firmId, row.id))[0]!, role);
    });
  }

  /** Gone for good. With jobs, the details are erased and only "Removed client" stays on them. */
  async removeClient(actor: UserActor, firmId: string, clientId: string): Promise<void> {
    await this.assertOn();
    await this.db.transaction(async (tx) => {
      await firmAccess(tx, actor.userId, firmId, 'client.write');
      const [row] = await rowsOf<{ id: string }>(
        tx,
        sql`SELECT id FROM firm_clients
             WHERE id = ${clientId} AND firm_id = ${firmId} AND erased_at IS NULL FOR UPDATE`,
      );
      if (!row) throw new ApiError('NOT_FOUND');
      const [used] = await rowsOf(
        tx,
        sql`SELECT 1 FROM projects WHERE firm_client_id = ${clientId} LIMIT 1`,
      );
      await tx.execute(
        used
          ? sql`UPDATE firm_clients SET name = 'Removed client', contact_kind = NULL,
                       contact_value = NULL, note = '', erased_at = now() WHERE id = ${clientId}`
          : sql`DELETE FROM firm_clients WHERE id = ${clientId}`,
      );
      // Rooms made from what the client wrote keep their sizes and prices, and lose the words.
      if (used)
        await tx.execute(sql`
          UPDATE intelligence_projects r
             SET revision = r.revision + 1, updated_at = now(),
                 body = r.body || jsonb_build_object(
                   'not_used', '[]'::jsonb, 'open', '[]'::jsonb, 'to_confirm', '[]'::jsonb,
                   'turns', (SELECT coalesce(jsonb_agg(t || '{"text":""}'::jsonb ORDER BY i), '[]')
                               FROM jsonb_array_elements(r.body->'turns') WITH ORDINALITY x(t, i)),
                   'facts', (SELECT coalesce(jsonb_agg(f || '{"words":null}'::jsonb ORDER BY i), '[]')
                               FROM jsonb_array_elements(r.body->'facts') WITH ORDINALITY x(f, i)))
           WHERE r.firm_id = ${firmId}
             AND r.job_id IN (SELECT id FROM projects
                               WHERE firm_id = ${firmId} AND firm_client_id = ${clientId})`);
      await this.write(tx, actor, firmId, 'firm_client.remove', {
        client_id: clientId,
        kept_place: used !== undefined,
      });
    });
  }
}
