import {
  redesignReceivedPath,
  type RedesignCardPayload,
  type RedesignVersionKind,
} from '@tatva/contracts';
import { sql } from 'drizzle-orm';
import type { AuditService } from '../../common/audit/audit.service';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { versionSeenNumberSql } from './version-seen-number';

type Runner = Pick<Tx, 'execute'>;

export interface OwnedVersion {
  id: string;
  project_id: string;
  number: number;
  /** The database's own count, photo included: what an approval record keeps. */
  stored_number: number;
  kind: RedesignVersionKind;
  made_with_ai: boolean;
  title: string;
  /** ARD 13: the version image's purpose and moderation state (share refusal). */
  file_purpose: string;
  file_moderation: string;
}

/** The caller's version in a project they own that is not deleted; anything else is 404. */
export async function ownedVersion(
  tx: Runner,
  userId: string,
  versionId: string,
  lock = false,
): Promise<OwnedVersion> {
  const rows = (await tx.execute(sql`
      SELECT v.id, v.project_id, ${sql.raw(versionSeenNumberSql('v'))} AS number, v.number AS stored_number,
             v.kind, v.made_with_ai, p.title,
             f.purpose::text AS file_purpose, f.moderation_status::text AS file_moderation
        FROM redesign_versions v
        JOIN design_projects p ON p.id = v.project_id AND p.deleted_at IS NULL
        JOIN files f ON f.id = v.file_id AND f.deleted_at IS NULL
       WHERE v.id = ${versionId} AND v.deleted_at IS NULL AND p.owner_user_id = ${userId}
       ${lock ? sql`FOR UPDATE OF p` : sql``}`)) as unknown as OwnedVersion[];
  const row = rows[0];
  if (!row) throw new ApiError('NOT_FOUND');
  return { ...row, number: Number(row.number), stored_number: Number(row.stored_number) };
}

/**
 * The one conversation share of a version (D-EC-1804): reuses the live grant or makes it, and gives
 * the `redesign` message's card and plain line. Used by "send to a professional" and by the
 * consultation request (HZ-09 FR-3). The caller has checked the owner and the review state.
 */
export async function shareVersionInConversation(
  tx: Tx,
  audit: AuditService,
  args: {
    me: string;
    version: OwnedVersion;
    conversationId: string;
    senderFirstName: string;
    webUrl: string;
  },
): Promise<{ card: RedesignCardPayload; fallback: string }> {
  const { me, version, conversationId } = args;
  const live = (await tx.execute(sql`
    SELECT id FROM redesign_shares
     WHERE version_id = ${version.id} AND kind = 'conversation'
       AND conversation_id = ${conversationId} AND revoked_at IS NULL
     LIMIT 1`)) as unknown as { id: string }[];
  let shareId = live[0]?.id;
  if (!shareId) {
    const [row] = (await tx.execute(sql`
      INSERT INTO redesign_shares (project_id, version_id, kind, conversation_id, created_by)
      VALUES (${version.project_id}, ${version.id}, 'conversation', ${conversationId}, ${me})
      RETURNING id`)) as unknown as { id: string }[];
    shareId = row!.id;
  }
  await audit.write(tx, {
    actor: { actorType: 'user', actorId: me },
    action: 'redesign_share.conversation_send',
    entityType: 'design_project',
    entityId: version.project_id,
    after: { share_id: shareId, version_id: version.id, conversation_id: conversationId },
  });
  const link = `${args.webUrl}${redesignReceivedPath(conversationId, shareId)}`;
  return {
    card: {
      type: 'redesign',
      project_id: version.project_id,
      share_id: shareId,
      version_id: version.id,
      version_number: version.number,
      title: version.title.slice(0, 200),
      made_with_ai: version.made_with_ai,
    },
    fallback:
      `${args.senderFirstName} sent a room design: ${version.title}, version ${version.number}. Open it on the web: ${link}`.slice(
        0,
        4000,
      ),
  };
}
