import { Inject, Injectable } from '@nestjs/common';
import type { RemovalHold, RemovalHoldList } from '@tatva/contracts';
import {
  ntf33RightsHeld,
  ntf66RightsHoldEnded,
  rightsHoldDedupeKey,
  type RightsContent,
} from '@tatva/core';
import { type DbHandle, reopenPortfolioProject, withholdPortfolioImage } from '@tatva/db';
import type { RemovalSnapshot } from '@tatva/storage';
import { sql, type SQL } from 'drizzle-orm';
import type { StaffActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import { runnerOf, type Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { LibraryOpsService } from '../library/library-ops.service';
import { NotificationService } from '../notifications/notification.service';
import { ProfessionalsService } from '../professionals/professionals.service';
import { holdPublication, publicationHeld, releasePublications } from '../publications/held';
import { removalOwnerSql, removalStandsSql } from '../safety/removal-sql';

const iso = (d: string | Date) => new Date(d).toISOString();

/** `removal_requests.rights_hold_snapshot` (0417). */
interface HoldSnapshot {
  files?: Record<string, string>;
  project_status?: string;
  /** The board's own page in Community, when the hold took it down too. */
  publications?: string[];
}
export interface HeldCase {
  id: string;
  target_kind: 'file' | 'portfolio_project' | 'board';
  target_id: string;
  kind: string;
  status: string;
  rights_held_at: string | Date | null;
  rights_hold_snapshot: HoldSnapshot | null;
}

const CONTENT: Record<HeldCase['target_kind'], RightsContent> = {
  file: 'photo',
  portfolio_project: 'project',
  board: 'board',
};

/**
 * PT-10 FR-6: once staff find a rights notice valid, the content is held (hidden, not deleted) until
 * the case is resolved, and the publisher is told, with the page where they can answer. The hold is
 * the one reports already use: a photo is `flagged`, a published project is `held_for_review`; a
 * board loses the shares it was sent with and its published page meanwhile.
 *
 * Reached only through a staff route behind `mvx_rights_notice`. Ending a hold is not behind the
 * switch: content held before it was switched off must still come back.
 */
@Injectable()
export class RightsHoldService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    private readonly audit: AuditService,
    private readonly notifications: NotificationService,
    private readonly professionals: ProfessionalsService,
    private readonly library: LibraryOpsService,
  ) {}

  /** The open cases whose content is held now. */
  async list(): Promise<RemovalHoldList> {
    const rows = (await this.db.db.execute(sql`
      SELECT id, rights_held_at FROM removal_requests
       WHERE rights_held_at IS NOT NULL AND status <> 'resolved'
       ORDER BY rights_held_at, id LIMIT 200`)) as unknown as {
      id: string;
      rights_held_at: string | Date;
    }[];
    return { data: rows.map((r) => ({ removal_id: r.id, held_at: iso(r.rights_held_at) })) };
  }

  async hold(staff: StaffActor, id: string, reason: string): Promise<RemovalHold> {
    return this.db.db.transaction(async (tx) => {
      const [req] = (await tx.execute(
        sql`SELECT * FROM removal_requests WHERE id = ${id} FOR UPDATE`,
      )) as unknown as HeldCase[];
      if (!req) throw new ApiError('NOT_FOUND');
      if (req.kind !== 'rights_holder' || req.status === 'resolved') {
        throw new ApiError('INVALID_STATE');
      }
      // Pressed twice: the first hold stands and nobody is told again.
      if (req.rights_held_at) return { removal_id: id, held_at: iso(req.rights_held_at) };

      const snapshot = await this.apply(tx, req, staff, reason);
      const [row] = (await tx.execute(sql`
        UPDATE removal_requests
           SET rights_held_at = now(), rights_hold_snapshot = ${JSON.stringify(snapshot)}::jsonb,
               status = 'acknowledged', acknowledged_at = coalesce(acknowledged_at, now())
         WHERE id = ${id} RETURNING rights_held_at`)) as unknown as {
        rights_held_at: string | Date;
      }[];
      await this.audit.write(tx, {
        actor: { actorType: 'staff', actorId: staff.staffId, reason },
        action: 'removal.rights_hold',
        entityType: 'removal_request',
        entityId: id,
        before: { status: req.status, ...snapshot },
        after: { status: 'acknowledged', target_kind: req.target_kind, target_id: req.target_id },
      });
      await this.tell(tx, req, 'held');
      return { removal_id: id, held_at: iso(row!.rights_held_at) };
    });
  }

  /** Hides the content and returns what it changed. */
  private async apply(
    tx: Tx,
    req: HeldCase,
    staff: StaffActor,
    reason: string,
  ): Promise<HoldSnapshot> {
    if (req.target_kind === 'board') {
      const [board] = (await tx.execute(
        sql`SELECT 1 FROM boards WHERE id = ${req.target_id} AND deleted_at IS NULL FOR UPDATE`,
      )) as unknown as unknown[];
      if (!board) throw new ApiError('NOT_FOUND');
      // The hold's own time, so that ending it gives back these shares and no others.
      await tx.execute(sql`
        UPDATE board_shares SET revoked_at = now()
         WHERE board_id = ${req.target_id} AND revoked_at IS NULL`);
      const pages = (await tx.execute(sql`
        SELECT p.id FROM publications p
         WHERE p.item_kind::text = 'board' AND p.item_id = ${req.target_id}
           AND p.status::text = 'published' AND NOT ${publicationHeld(sql`p.id`)}
         ORDER BY p.id FOR UPDATE OF p`)) as unknown as { id: string }[];
      for (const p of pages) await tx.execute(holdPublication(p.id));
      return { publications: pages.map((p) => p.id) };
    }
    if (req.target_kind === 'portfolio_project') {
      const [project] = (await tx.execute(sql`
        SELECT status::text AS status FROM portfolio_projects
         WHERE id = ${req.target_id} AND deleted_at IS NULL FOR UPDATE`)) as unknown as {
        status: string;
      }[];
      if (!project) throw new ApiError('NOT_FOUND');
      // A draft or hidden project keeps its state; publishing it is refused while the hold stands.
      if (project.status === 'published') {
        await tx.execute(sql`
          UPDATE portfolio_projects SET status = 'held_for_review' WHERE id = ${req.target_id}`);
      }
      return { project_status: project.status };
    }
    // A published library file leaves every member surface through its own step (D-TC-53).
    await this.library.onRemovalOpened(tx, req.target_id, staff, reason);
    await this.lockProjectsOf(tx, req.target_id);
    const [file] = (await tx.execute(sql`
      SELECT moderation_status::text AS status FROM files
       WHERE id = ${req.target_id} AND deleted_at IS NULL FOR UPDATE`)) as unknown as {
      status: string;
    }[];
    if (!file) throw new ApiError('NOT_FOUND');
    // A private file (a message, papers for a check) is shown to nobody else, and a hold would not
    // change it: never tell its owner that it is hidden.
    if (file.status === 'not_applicable') throw new ApiError('INVALID_STATE');
    if (file.status === 'approved' || file.status === 'pending') {
      await tx.execute(
        sql`UPDATE files SET moderation_status = 'flagged' WHERE id = ${req.target_id}`,
      );
      const professionals = new Set<string>();
      for (const image of await this.imagesOf(tx, req.target_id)) {
        // The cover stays pointed at it, as for any photo that may still come back.
        const held = await withholdPortfolioImage(runnerOf(tx), image.id, { moveCover: false });
        if (held) professionals.add(held.professionalId);
      }
      for (const p of professionals) await this.professionals.refreshMissing(p, tx);
    }
    return { files: { [req.target_id]: file.status } };
  }

  /**
   * The case was resolved without a removal: the content returns to what it was, unless a report, a
   * staff hide or another removal keeps it down. A project or a board: call it once the case is
   * `resolved`, so this hold no longer counts. A file: call it before the library's own step, which
   * publishes a library photo again only when its file is approved. Does nothing for a case that held
   * nothing.
   */
  async release(tx: Tx, req: HeldCase): Promise<Record<string, unknown> | null> {
    if (!req.rights_held_at) return null;
    const back = await this.putBack(tx, req);
    await this.tell(tx, req, back ? 'back' : 'ended');
    return { rights_hold: back ? 'content_back' : 'content_still_down' };
  }

  private async putBack(tx: Tx, req: HeldCase): Promise<boolean> {
    if (req.target_kind === 'board') {
      const [board] = (await tx.execute(
        sql`SELECT 1 FROM boards WHERE id = ${req.target_id} AND deleted_at IS NULL FOR UPDATE`,
      )) as unknown as unknown[];
      if (!board) return false;
      const [other] = (await tx.execute(sql`
        SELECT 1 WHERE EXISTS (
            SELECT 1 FROM removal_requests o
             WHERE o.target_kind = 'board' AND o.target_id = ${req.target_id}
               AND ${removalStandsSql('o')})
          OR EXISTS (
            SELECT 1 FROM moderation_actions m
             WHERE m.target_type::text = 'board' AND m.target_id = ${req.target_id}
               AND m.action = 'hide' AND m.source = 'staff'
               AND NOT EXISTS (SELECT 1 FROM moderation_actions r
                                WHERE r.target_type = m.target_type AND r.target_id = m.target_id
                                  AND r.action = 'restore' AND r.created_at > m.created_at))`)) as unknown as unknown[];
      if (other) return false;
      await tx.execute(sql`
        UPDATE board_shares s SET revoked_at = NULL
         WHERE s.board_id = ${req.target_id}
           AND s.revoked_at = (SELECT rights_held_at FROM removal_requests WHERE id = ${req.id})
           AND NOT EXISTS (SELECT 1 FROM board_shares n
                            WHERE n.board_id = s.board_id AND n.revoked_at IS NULL
                              AND n.conversation_id = s.conversation_id)`);
      // The pages the hold took down, and one a report had held that staff restored meanwhile.
      const pages = (await tx.execute(sql`
        SELECT p.id FROM publications p
         WHERE p.item_kind::text = 'board' AND p.item_id = ${req.target_id}
           AND (p.id::text IN (SELECT jsonb_array_elements_text(rights_hold_snapshot->'publications')
                                 FROM removal_requests WHERE id = ${req.id})
             OR ${this.restoredSinceHold(req.id, 'publication', sql`p.id`)})
         ORDER BY p.id`)) as unknown as { id: string }[];
      await releasePublications(
        tx,
        pages.map((p) => p.id),
      );
      return true;
    }
    if (req.target_kind === 'portfolio_project') {
      await tx.execute(
        sql`SELECT 1 FROM portfolio_projects WHERE id = ${req.target_id} FOR UPDATE`,
      );
      await this.reopen(tx, req.target_id);
      return this.projectIsPublic(tx, req.target_id);
    }
    // Lock order (D-TC-53): the library asset, then the projects, then the file.
    await tx.execute(sql`SELECT 1 FROM library_assets WHERE file_id = ${req.target_id} FOR UPDATE`);
    await this.lockProjectsOf(tx, req.target_id);
    let was = req.rights_hold_snapshot?.files?.[req.target_id];
    if (was === 'flagged' || was === 'removed') {
      // Already down when the hold began. If staff restored it meanwhile, only the hold kept it.
      const [restored] = (await tx.execute(sql`
        SELECT 1 FROM portfolio_images pi
         WHERE pi.file_id = ${req.target_id}
           AND ${this.restoredSinceHold(req.id, 'portfolio_image', sql`pi.id`)}`)) as unknown as unknown[];
      if (restored) was = 'approved';
    }
    const images = await this.imagesOf(tx, req.target_id);
    if (was === 'approved' || was === 'pending') {
      // Still held when a report holds one of its photos; staff decide that on the report.
      await tx.execute(sql`
        UPDATE files f SET moderation_status = ${was}::moderation_status
         WHERE f.id = ${req.target_id} AND f.moderation_status = 'flagged' AND f.deleted_at IS NULL
           AND NOT EXISTS (
             SELECT 1 FROM reports r JOIN portfolio_images pi ON pi.id = r.target_id
              WHERE r.target_type = 'portfolio_image' AND pi.file_id = f.id
                AND r.auto_hidden_at IS NOT NULL AND r.status IN ('open', 'in_review'))`);
      for (const image of images) {
        await this.reopen(tx, image.project_id);
        await this.professionals.refreshMissing(image.professional_id, tx);
      }
    }
    const [file] = (await tx.execute(sql`
      SELECT moderation_status::text AS status FROM files
       WHERE id = ${req.target_id} AND deleted_at IS NULL`)) as unknown as { status: string }[];
    if (file?.status !== 'approved') return false;
    for (const image of images) {
      if (await this.projectIsPublic(tx, image.project_id)) return true;
    }
    return images.length === 0;
  }

  /** Staff restored this target after the hold of this case began. */
  private restoredSinceHold(caseId: string, type: 'portfolio_image' | 'publication', id: SQL): SQL {
    return sql`EXISTS (
      SELECT 1 FROM moderation_actions back
       WHERE back.target_type::text = ${type} AND back.target_id = ${id} AND back.action = 'restore'
         AND back.created_at >= (SELECT rights_held_at FROM removal_requests WHERE id = ${caseId}))`;
  }

  /** The shared release rule, unless staff hid the project or removed it for another reason. */
  private async reopen(tx: Tx, projectId: string): Promise<void> {
    const [free] = (await tx.execute(sql`
      SELECT 1 FROM portfolio_projects
       WHERE id = ${projectId} AND moderation_hidden_at IS NULL`)) as unknown as unknown[];
    if (free) await reopenPortfolioProject(runnerOf(tx), projectId, { force: false });
  }

  private async projectIsPublic(tx: Tx, projectId: string): Promise<boolean> {
    const [row] = (await tx.execute(sql`
      SELECT 1 FROM portfolio_projects
       WHERE id = ${projectId} AND status = 'published' AND deleted_at IS NULL`)) as unknown as unknown[];
    return row !== undefined;
  }

  private async imagesOf(tx: Tx, fileId: string) {
    return (await tx.execute(sql`
      SELECT pi.id, pi.project_id, pp.professional_id
        FROM portfolio_images pi JOIN portfolio_projects pp ON pp.id = pi.project_id
       WHERE pi.file_id = ${fileId} AND pp.deleted_at IS NULL
       ORDER BY pi.project_id, pi.id`)) as unknown as {
      id: string;
      project_id: string;
      professional_id: string;
    }[];
  }

  /** Lock order as everywhere else: project rows first, then the file row. */
  private async lockProjectsOf(tx: Tx, fileId: string): Promise<void> {
    await tx.execute(sql`
      SELECT 1 FROM portfolio_projects
       WHERE id IN (SELECT project_id FROM portfolio_images WHERE file_id = ${fileId})
       ORDER BY id FOR UPDATE`);
  }

  /** The publisher, in-app: never who complained, what they wrote, or a deadline (section 11). */
  private async tell(tx: Tx, req: HeldCase, step: 'held' | 'back' | 'ended'): Promise<void> {
    const [row] = (await tx.execute(sql`
      SELECT ${removalOwnerSql('rr')} AS owner,
             CASE rr.target_kind
               WHEN 'board' THEN (SELECT name FROM boards WHERE id = rr.target_id)
               WHEN 'portfolio_project' THEN
                 (SELECT title FROM portfolio_projects WHERE id = rr.target_id)
               ELSE (SELECT pp.title FROM portfolio_images pi
                       JOIN portfolio_projects pp ON pp.id = pi.project_id
                      WHERE pi.file_id = rr.target_id ORDER BY pp.created_at, pp.id LIMIT 1)
             END AS title,
             rr.target_kind = 'file' AND EXISTS (
               SELECT 1 FROM files f WHERE f.id = rr.target_id
                  AND f.source_kind::text IN ('licensed', 'tatva_owned')) AS ours,
             rr.counter_notice_at IS NOT NULL AS answered
        FROM removal_requests rr WHERE rr.id = ${req.id}`)) as unknown as {
      owner: string | null;
      title: string | null;
      ours: boolean;
      answered: boolean;
    }[];
    // A library file has no member who published it.
    if (!row?.owner || row.ours) return;
    const content = CONTENT[req.target_kind];
    await this.notifications.emit(tx, {
      userId: row.owner,
      copy:
        step === 'held'
          ? ntf33RightsHeld(content, row.title, row.answered)
          : ntf66RightsHoldEnded(content, row.title, step === 'back'),
      entity: { type: 'removal_request', id: req.id },
      dedupeKey: rightsHoldDedupeKey(req.id, step === 'held' ? 'held' : 'ended'),
    });
  }
}

/**
 * What a removal records so that an overturned appeal can put it back (0400), when a rights hold had
 * already changed it: the state from before the hold, not the held one.
 */
export function beforeRightsHold(now: RemovalSnapshot, req: HeldCase): RemovalSnapshot {
  const held = req.rights_held_at ? req.rights_hold_snapshot : null;
  if (!held) return now;
  const files = { ...now.files };
  for (const [id, status] of Object.entries(held.files ?? {})) {
    if (files[id] === 'flagged') files[id] = status;
  }
  const projects = { ...now.projects };
  const project = projects[req.target_id];
  if (project?.status === 'held_for_review' && held.project_status) {
    projects[req.target_id] = { ...project, status: held.project_status };
  }
  return { files, projects };
}
