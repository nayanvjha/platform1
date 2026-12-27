import { Injectable } from '@nestjs/common';
import { schema } from '@tatva/db';
import type { TransactionSql } from 'postgres';
import { currentRequestId } from '../request-context';
import type { Tx } from '../database/transaction';
import { redactForAudit } from './redact';

export type AuditEntry =
  | { actorType: 'system'; actorId?: undefined; reason?: string }
  | { actorType: 'user'; actorId: string; reason?: string }
  | { actorType: 'staff'; actorId: string; reason: string };

export interface AuditWrite {
  actor: AuditEntry;
  /** Dotted action name, e.g. "staff.bootstrap_super_admin". */
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  ip?: string | null;
  userAgent?: string | null;
}

const checked = (entry: AuditWrite): AuditWrite => {
  if (!/^[a-z][a-z0-9_]*(\.[a-z0-9][a-z0-9_]*)+$/.test(entry.action)) {
    throw new Error(`audit action must be dotted snake_case: ${entry.action}`);
  }
  return entry;
};

/**
 * Writes one audit_log row inside the caller's transaction (08 §1.14): if the audit insert
 * fails, the business change fails with it. audit_log is append-only at the database level.
 */
@Injectable()
export class AuditService {
  /** The same row, for a service whose transaction is the plain SQL one. */
  async writeSql(tx: TransactionSql, entry: AuditWrite): Promise<void> {
    checked(entry);
    const json = (v: Record<string, unknown> | null | undefined) => {
      const safe = redactForAudit(v);
      return safe ? JSON.stringify(safe) : null;
    };
    await tx`
      INSERT INTO audit_log (actor_type, actor_id, action, entity_type, entity_id, before, after,
                             reason, request_id, ip, user_agent)
      VALUES (${entry.actor.actorType}, ${entry.actor.actorId ?? null}, ${entry.action},
              ${entry.entityType}, ${entry.entityId ?? null}, ${json(entry.before)}::text::jsonb,
              ${json(entry.after)}::text::jsonb, ${entry.actor.reason ?? null},
              ${currentRequestId() ?? null}, ${entry.ip ?? null}, ${entry.userAgent ?? null})`;
  }

  async write(tx: Tx, entry: AuditWrite): Promise<void> {
    checked(entry);
    await tx.insert(schema.auditLog).values({
      actorType: entry.actor.actorType,
      actorId: entry.actor.actorId ?? null,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      before: redactForAudit(entry.before),
      after: redactForAudit(entry.after),
      reason: entry.actor.reason ?? null,
      requestId: currentRequestId() ?? null,
      ip: entry.ip ?? null,
      userAgent: entry.userAgent ?? null,
    });
  }
}
