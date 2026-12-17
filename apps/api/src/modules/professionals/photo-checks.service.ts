import { Inject, Injectable } from '@nestjs/common';
import type { ProfessionalPhotoChecks, WaitingPhotoKind } from '@tatva/contracts';
import { type DbHandle, readyPortfolioImageCountSql, schema, settleWaitingImage } from '@tatva/db';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { AuditService } from '../../common/audit/audit.service';
import { runnerOf, type Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { isReady } from '../files/files.service';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import { ProfessionalsService } from './professionals.service';
import { dropWaitingFile } from './profile-image';

const COLUMN = { profile_photo: 'waitingCoverFileId', logo: 'waitingLogoFileId' } as const;

/**
 * The pictures of a professional that Tatva has not finished checking (0202). A person may approve
 * them hours later, when the app that sent them is closed, so the server remembers which file is the
 * profile photo and which the logo, and the approval puts it in place (`settleWaitingImage`).
 */
@Injectable()
export class PhotoChecksService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    private readonly professionals: ProfessionalsService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  async get(userId: string): Promise<ProfessionalPhotoChecks> {
    const row = await this.professionals.row(userId);
    if (!row) throw new ApiError('NOT_FOUND', { reason: 'not_started' });
    return this.view(row.id, this.db.db);
  }

  /** Use `fileId` once it is approved, at once when it already is; null forgets the waiting one. */
  async set(
    userId: string,
    kind: WaitingPhotoKind,
    fileId: string | null,
  ): Promise<ProfessionalPhotoChecks> {
    return this.db.db.transaction(async (tx) => {
      const row = await this.professionals.requireRow(userId, tx, true);
      const column = COLUMN[kind];
      const before = row[column];
      const inUse = [row.coverFileId, row.logoFileId].includes(fileId);
      if (fileId && inUse) {
        const current = kind === 'logo' ? row.logoFileId : row.coverFileId;
        // The approval came first and put it in place: nothing is left to wait for.
        if (current === fileId) return this.view(row.id, tx);
        throw this.invalid('already_used');
      }
      if (fileId === before) return this.view(row.id, tx);

      let ready = false;
      if (fileId) {
        const other = kind === 'logo' ? row.waitingCoverFileId : row.waitingLogoFileId;
        if (fileId === other) throw this.invalid('already_used');
        const [file] = await tx
          .select()
          .from(schema.files)
          .where(
            and(
              eq(schema.files.id, fileId),
              eq(schema.files.ownerUserId, userId),
              eq(schema.files.purpose, 'cover'),
              isNull(schema.files.deletedAt),
            ),
          )
          // A staff decision holds this row: it is either seen here or sees what is written here.
          .for('update');
        if (!file) throw this.invalid('not_own_cover_file');
        // Not yet `upload_completed_at`: the app says what the picture is for while it finishes sending.
        if (file.scanStatus === 'blocked' || file.moderationStatus === 'removed') {
          throw new ApiError('FILE_NOT_READY', {
            scan_status: file.scanStatus,
            moderation_status: file.moderationStatus,
          });
        }
        ready = isReady(file);
      }
      await tx
        .update(schema.professionals)
        .set({ [column]: fileId })
        .where(eq(schema.professionals.id, row.id));
      // The picture it replaces was never shown; staff need not look at it.
      await dropWaitingFile(tx, before);
      if (fileId && ready) await settleWaitingImage(runnerOf(tx), fileId, true);
      await this.audit.write(tx, {
        actor: { actorType: 'user', actorId: userId },
        action: 'professional.waiting_image_set',
        entityType: 'professional',
        entityId: row.id,
        after: { kind, file_id: fileId },
      });
      return this.view(row.id, tx);
    });
  }

  private invalid(rule: string) {
    return new ApiError('VALIDATION_FAILED', { fields: [{ path: 'file_id', rule }] });
  }

  private async view(
    professionalId: string,
    runner: DbHandle['db'] | Tx,
  ): Promise<ProfessionalPhotoChecks> {
    const { min_onboarding_images: needed } = await this.settings.get(
      SETTING.professionalLimits.key,
      SETTING.professionalLimits.schema,
    );
    const waiting = (alias: string) =>
      sql.raw(
        `${alias}.deleted_at IS NULL AND ${alias}.scan_status <> 'blocked' AND ${alias}.moderation_status IN ('pending', 'flagged')`,
      );
    // An upload that never finished is not being checked by anyone.
    const sent = sql`${waiting('f')} AND f.upload_completed_at IS NOT NULL`;
    const [row] = (await runner.execute(sql`
      SELECT (SELECT f.id FROM files f WHERE f.id = pr.waiting_cover_file_id AND ${sent}) AS cover,
             (SELECT f.id FROM files f WHERE f.id = pr.waiting_logo_file_id AND ${sent}) AS logo,
             ${sql.raw(readyPortfolioImageCountSql('pr'))} AS ready,
             (SELECT count(*)::int
                FROM portfolio_images pi
                JOIN portfolio_projects pp ON pp.id = pi.project_id AND pp.deleted_at IS NULL
                JOIN files f ON f.id = pi.file_id
               WHERE pp.professional_id = pr.id AND pi.moderation_hidden_at IS NULL
                 AND ${waiting('f')}) AS waiting
        FROM professionals pr WHERE pr.id = ${professionalId}`)) as unknown as {
      cover: string | null;
      logo: string | null;
      ready: number;
      waiting: number;
    }[];
    return {
      profile_photo: row!.cover ? { file_id: row!.cover } : null,
      logo: row!.logo ? { file_id: row!.logo } : null,
      project_photos: { ready: Number(row!.ready), waiting: Number(row!.waiting), needed },
    };
  }
}
