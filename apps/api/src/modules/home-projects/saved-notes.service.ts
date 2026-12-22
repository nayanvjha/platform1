import { Inject, Injectable } from '@nestjs/common';
import { type ProjectSavedNotes, SAVED_NOTES_MAX } from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { projectAccess } from '../projects/project-access';
import { FeatureFlagsService } from '../settings/feature-flags.service';

/**
 * UX-06 FR-7: the "Liked because" lines of a project's brief. The caller's own `item_note`s on
 * their own live boards linked to the project, whole and unchanged, newest first. A note is private
 * to the board's owner (`BoardLikes`), so linking a board does not show it to anyone else.
 */
@Injectable()
export class SavedNotesService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly features: FeatureFlagsService,
  ) {}

  async read(actor: UserActor, projectId: string): Promise<ProjectSavedNotes> {
    const [spine, journey] = await Promise.all([
      this.features.isOn('project_spine'),
      this.features.isOn('smc_journey'),
    ]);
    if (!spine || !journey) throw new ApiError('FEATURE_OFF');
    await projectAccess(this.handle.db, actor.userId, projectId, 'view');
    const notes = (await this.handle.db.execute(sql`
      SELECT i.id AS item_id, i.board_id, i.item_note AS note
        FROM board_items i
        JOIN boards b ON b.id = i.board_id
       WHERE b.owner_user_id = ${actor.userId} AND b.deleted_at IS NULL
         AND i.item_note IS NOT NULL
         AND EXISTS (SELECT 1 FROM project_assets a
                      WHERE a.project_id = ${projectId} AND a.kind = 'board'
                        AND a.board_id = b.id AND a.deleted_at IS NULL)
       ORDER BY i.created_at DESC, i.id
       LIMIT ${SAVED_NOTES_MAX}`)) as unknown as ProjectSavedNotes['notes'];
    return { notes: [...notes] };
  }
}
