import { Inject, Injectable } from '@nestjs/common';
import { PROVIDER_TERMS, termsAllowFirm } from '@tatva/ai';
import type {
  FirmAccessHistory,
  FirmDataCount,
  FirmDataExport,
  FirmDeletionCreate,
  FirmDeletionPreview,
  FirmDeletionReport,
  FirmPermissionNow,
  FirmPermissionPurpose,
  FirmPermissionPut,
  FirmPrivacy,
} from '@tatva/contracts';
import { countFirmData, firmDataCounts, readFirmAiState, type DbHandle } from '@tatva/db';
import {
  FIRM_EXPORT_ATTEMPTS,
  FIRM_EXPORT_JOB,
  type FirmExportData,
  type Storage,
} from '@tatva/storage';
import type { Queue } from 'bullmq';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { enterScope } from '../../common/firm-scope';
import { DB, EXPORT_JOBS, STORAGE } from '../../infra/infra.module';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import { firmAccess, type FirmAccess } from './firm-access';
import { invalid, rowsOf } from './firms.service';

const LINK_S = 300;
const HISTORY_SHOWN = 200;
type When = Date | string;
const iso = (d: When) => new Date(d).toISOString();
const isoOrNull = (d: When | null) => (d === null ? null : iso(d));

interface ExportRow {
  id: string;
  status: FirmDataExport['status'];
  created_at: When;
  expires_at: When | null;
  byte_size: string | number | null;
  error_code: FirmDataExport['error_code'];
  storage_key: string | null;
}

/** What the owner reads for each audited act. An act without words here is shown by its area only. */
const ACTS: Record<string, string> = {
  'firm.create': 'started the firm',
  'firm.details_update': "changed the firm's details",
  'firm.rates_added': 'loaded a rate file',
  'firm.rates_exported': 'downloaded the rates',
  'firm.rates_withdrawn': 'withdrew a rate version',
  'firm.ai_allowed': "allowed Tatva AI for the firm's work",
  'firm.ai_taken_back': "took back Tatva AI for the firm's work",
  'firm.support_allowed': 'allowed Tatva support to look in',
  'firm.support_taken_back': 'took back the look of Tatva support',
  'firm.measure_allowed': 'allowed timing of tasks',
  'firm.measure_taken_back': 'took back timing of tasks',
  'firm.timing_export': 'took out the times of the tasks',
  'firm.data_export': "asked for a copy of the firm's data",
  'firm.data_download': "opened the link to the copy of the firm's data",
  'firm.deletion_request': "asked for the firm's deletion",
  'firm.deletion_cancel': "cancelled the firm's deletion",
  'firm.support_open': 'opened support access',
  'firm.support_read': 'looked at the firm for support',
  'firm.support_end': 'ended support access',
  'firm_member.invite': 'invited someone',
  'firm_member.accept': 'joined the firm',
  'firm_member.decline': 'declined an invitation',
  'firm_member.role': "changed someone's role",
  'firm_member.leave': 'left the firm',
  'firm_member.remove': 'removed someone from the firm',
  'firm_client.create': 'added a client',
  'firm_client.update': 'changed a client',
  'firm_client.remove': 'removed a client',
  'firm_job.create': 'started a job',
  'firm_job.rename': 'renamed a job',
  'firm_job.close': 'closed a job',
  'firm_job.plan_add': 'added a plan to a job',
  'firm_job.quote_check': 'checked a quote',
  'firm_job.actual_add': 'recorded what a line of a job cost',
  'firm_job.approval_record': "recorded a client's agreement",
};

/**
 * What a firm allows, its copy of its data and its deletion. Only an owner reaches any of
 * it. An answer about AI or support is a new row each time and counts at once: the next AI call and
 * the next look by support read it (`firm-guard.ts`, migration 0470). Nothing here can allow
 * training; there is no value for it.
 */
@Injectable()
export class FirmPrivacyService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    @Inject(STORAGE) private readonly storage: Storage,
    @Inject(EXPORT_JOBS) private readonly jobs: Queue,
    private readonly flags: FeatureFlagsService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  private async assertOn(): Promise<void> {
    await this.flags.assertFirms();
    await this.flags.assertOn('lab_firm_privacy');
  }

  /** The owner's own transaction, with the firm row held so two answers cannot cross. */
  private asOwner<T>(
    actor: UserActor,
    firmId: string,
    work: (tx: Tx, firm: FirmAccess) => Promise<T>,
  ): Promise<T> {
    return this.handle.db.transaction(async (tx) =>
      work(tx, await firmAccess(tx, actor.userId, firmId, 'firm.data', true)),
    );
  }

  private log(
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

  async get(actor: UserActor, firmId: string): Promise<FirmPrivacy> {
    await this.assertOn();
    const { db } = this.handle;
    await firmAccess(db, actor.userId, firmId, 'firm.data');
    const now = await rowsOf<{
      purpose: FirmPermissionPurpose;
      allowed: boolean;
      created_at: When;
      person: string | null;
    }>(
      db,
      sql`SELECT DISTINCT ON (p.purpose) p.purpose, p.allowed, p.created_at,
                 split_part(btrim(u.name), ' ', 1) AS person
            FROM firm_permissions p LEFT JOIN users u ON u.id = p.decided_by_user_id
           WHERE p.firm_id = ${firmId} ORDER BY p.purpose, p.seq DESC`,
    );
    const answer = (purpose: FirmPermissionPurpose): FirmPermissionNow => {
      const row = now.find((r) => r.purpose === purpose);
      return {
        allowed: row?.allowed ?? false,
        decided_at: isoOrNull(row?.created_at ?? null),
        decided_by: row?.person || null,
      };
    };
    const [last] = await rowsOf<ExportRow>(
      db,
      sql`SELECT id, status, created_at, expires_at, byte_size, error_code, storage_key
            FROM firm_exports WHERE firm_id = ${firmId} ORDER BY created_at DESC LIMIT 1`,
    );
    const [deletion] = await rowsOf<{
      id: string;
      created_at: When;
      execute_after: When;
      person: string | null;
    }>(
      db,
      sql`SELECT d.id, d.created_at, d.execute_after, split_part(btrim(u.name), ' ', 1) AS person
            FROM firm_deletions d LEFT JOIN users u ON u.id = d.requested_by_user_id
           WHERE d.firm_id = ${firmId} AND d.status = 'waiting'`,
    );
    return {
      ai: answer('ai'),
      support: answer('support'),
      measure: (await this.flags.isOn('lab_pilot_measure')) ? answer('measure') : null,
      ai_providers: (await readFirmAiState(this.handle.sql, firmId)).approved
        .filter(termsAllowFirm)
        .map((name) => {
          const { route, use, keeps, location, read_on } = PROVIDER_TERMS[name]!;
          return { route, use, keeps, location, read_on };
        }),
      ai_text_days: await this.settings.get(
        SETTING.aiFirmTextDays.key,
        SETTING.aiFirmTextDays.schema,
      ),
      last_export: last ? this.exportOut(last, null) : null,
      deletion: deletion
        ? {
            id: deletion.id,
            requested_at: iso(deletion.created_at),
            execute_after: iso(deletion.execute_after),
            requested_by: deletion.person || null,
          }
        : null,
    };
  }

  async decide(
    actor: UserActor,
    firmId: string,
    purpose: FirmPermissionPurpose,
    body: FirmPermissionPut,
  ): Promise<FirmPrivacy> {
    await this.assertOn();
    if (purpose === 'measure') await this.flags.assertOn('lab_pilot_measure');
    await this.asOwner(actor, firmId, async (tx) => {
      await tx.execute(sql`
        INSERT INTO firm_permissions (firm_id, purpose, allowed, wording_version, decided_by_user_id)
        VALUES (${firmId}, ${purpose}, ${body.allowed}, ${body.wording_version}, ${actor.userId})`);
      await this.log(
        tx,
        actor,
        firmId,
        `firm.${purpose}_${body.allowed ? 'allowed' : 'taken_back'}`,
        { wording_version: body.wording_version },
      );
    });
    return this.get(actor, firmId);
  }

  async history(actor: UserActor, firmId: string): Promise<FirmAccessHistory> {
    await this.assertOn();
    await firmAccess(this.handle.db, actor.userId, firmId, 'firm.data');
    const rows = await rowsOf<{
      created_at: When;
      action: string;
      by_support: boolean;
      person: string | null;
      reason: string | null;
    }>(this.handle.db, sql`SELECT * FROM tatva_firm_history(${firmId}, ${HISTORY_SHOWN})`);
    return {
      data: rows.map((r) => ({
        at: iso(r.created_at),
        what: ACTS[r.action] ?? 'changed something in the firm',
        who: r.by_support ? 'Tatva support' : r.person || 'Someone who has left Tatva',
        reason: r.reason,
      })),
    };
  }

  // -- a copy of the data ----------------------------------------------------------------------

  private exportOut(r: ExportRow, url: string | null): FirmDataExport {
    const gone = r.status === 'ready' && new Date(r.expires_at!) <= new Date();
    return {
      id: r.id,
      status: gone ? 'expired' : r.status,
      created_at: iso(r.created_at),
      expires_at: isoOrNull(r.expires_at),
      byte_size: r.byte_size === null ? null : Number(r.byte_size),
      error_code: r.error_code,
      url: gone ? null : url,
    };
  }

  /** One copy at a time: a second press answers with the copy that is being made. */
  async createExport(actor: UserActor, firmId: string): Promise<FirmDataExport> {
    await this.assertOn();
    const made = await this.asOwner(actor, firmId, async (tx) => {
      const [open] = await rowsOf<{ id: string }>(
        tx,
        sql`SELECT id FROM firm_exports
             WHERE firm_id = ${firmId} AND status IN ('queued', 'building')`,
      );
      if (open) return { id: open.id, fresh: false };
      const [row] = await rowsOf<{ id: string }>(
        tx,
        sql`INSERT INTO firm_exports (firm_id, requested_by_user_id)
            VALUES (${firmId}, ${actor.userId}) RETURNING id`,
      );
      await this.log(tx, actor, firmId, 'firm.data_export', { export_id: row!.id });
      return { id: row!.id, fresh: true };
    });
    if (made.fresh) {
      const data: FirmExportData = { export_id: made.id };
      await this.jobs.add(FIRM_EXPORT_JOB, data, {
        jobId: `firm-data-${made.id}`,
        attempts: FIRM_EXPORT_ATTEMPTS,
        backoff: { type: 'exponential', delay: 5_000 },
      });
    }
    return this.getExport(actor, firmId, made.id);
  }

  async getExport(actor: UserActor, firmId: string, exportId: string): Promise<FirmDataExport> {
    await this.assertOn();
    await firmAccess(this.handle.db, actor.userId, firmId, 'firm.data');
    const [row] = await rowsOf<ExportRow>(
      this.handle.db,
      sql`SELECT id, status, created_at, expires_at, byte_size, error_code, storage_key
            FROM firm_exports WHERE id = ${exportId} AND firm_id = ${firmId}`,
    );
    if (!row) throw new ApiError('NOT_FOUND');
    if (row.status !== 'ready' || new Date(row.expires_at!) <= new Date())
      return this.exportOut(row, null);
    const link = await this.storage.signedRead(row.storage_key!, 'application/zip', LINK_S);
    await this.handle.db.transaction((tx) =>
      this.log(tx, actor, firmId, 'firm.data_download', { export_id: exportId }),
    );
    return this.exportOut(row, link.url);
  }

  // -- deletion --------------------------------------------------------------------------------

  async preview(actor: UserActor, firmId: string): Promise<FirmDeletionPreview> {
    await this.assertOn();
    const firm = await firmAccess(this.handle.db, actor.userId, firmId, 'firm.data');
    const counts = await countFirmData(this.handle.sql, firmId);
    return {
      firm_name: firm.name,
      wait_days: await this.waitDays(),
      counts: firmDataCounts(counts),
      people: counts.firm_members ?? 0,
      backup_days: (await this.backupDays()) ?? null,
    };
  }

  private waitDays(): Promise<number> {
    return this.settings.get(SETTING.deletionGraceDays.key, SETTING.deletionGraceDays.schema);
  }

  private backupDays(): Promise<number | undefined> {
    return this.settings.getOptional(SETTING.backupDays.key, SETTING.backupDays.schema);
  }

  async requestDeletion(
    actor: UserActor,
    firmId: string,
    body: FirmDeletionCreate,
  ): Promise<FirmPrivacy> {
    await this.assertOn();
    const days = await this.waitDays();
    await this.asOwner(actor, firmId, async (tx, firm) => {
      if (body.firm_name.trim() !== firm.name.trim()) throw invalid('firm_name', 'not_the_name');
      const [row] = await rowsOf<{ id: string }>(
        tx,
        sql`INSERT INTO firm_deletions (firm_id, requested_by_user_id, execute_after)
            VALUES (${firmId}, ${actor.userId}, now() + make_interval(days => ${days}::int))
            ON CONFLICT (firm_id) WHERE status = 'waiting' DO NOTHING RETURNING id`,
      );
      if (!row) throw new ApiError('PROJECT_STATE', { reason: 'deletion_waiting' });
      await this.log(tx, actor, firmId, 'firm.deletion_request', { deletion_id: row.id });
    });
    return this.get(actor, firmId);
  }

  async cancelDeletion(actor: UserActor, firmId: string): Promise<FirmPrivacy> {
    await this.assertOn();
    await this.asOwner(actor, firmId, async (tx) => {
      const [row] = await rowsOf<{ id: string }>(
        tx,
        sql`UPDATE firm_deletions
               SET status = 'cancelled', cancelled_at = now(), cancelled_by_user_id = ${actor.userId}
             WHERE firm_id = ${firmId} AND status = 'waiting' RETURNING id`,
      );
      if (!row) throw new ApiError('NOT_FOUND');
      await this.log(tx, actor, firmId, 'firm.deletion_cancel', { deletion_id: row.id });
    });
    return this.get(actor, firmId);
  }

  /** The firm and every role in it are gone, so the report is read by the person who asked for it. */
  async report(actor: UserActor, id: string): Promise<FirmDeletionReport> {
    await this.assertOn();
    await enterScope(this.handle.db, { userId: actor.userId });
    const [row] = await rowsOf<{
      completed_at: When;
      report: { counts: FirmDataCount[]; files_marked: number; backups_gone_on: string | null };
    }>(
      this.handle.db,
      sql`SELECT completed_at, report FROM firm_deletions
           WHERE id = ${id} AND requested_by_user_id = ${actor.userId} AND status = 'done'`,
    );
    if (!row) throw new ApiError('NOT_FOUND');
    return { id, completed_at: iso(row.completed_at), ...row.report };
  }
}
