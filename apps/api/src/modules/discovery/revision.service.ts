import { Inject, Injectable } from '@nestjs/common';
import { professionalPublicSql, projectPublicSql, readyImageSql, type DbHandle } from '@tatva/db';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';

/** How long one answer serves every phone that asks (part of the 5 second target). */
export const REVISION_MEMO_MS = 500;
/**
 * After the database gave up on the read, how long everyone is told to wait. The refusal itself is
 * held that long too: without it the next phone to ask would start the same slow read at once.
 */
export const REVISION_TIMEOUT_HOLD_S = 5;
const QUERY_CANCELED = '57014';

/**
 * `GET /discovery/revision`: one value that changes when the marketplace changes. It is a hash of
 * the rows that pass the public rule, read from committed data each time. A counter moved by a
 * trigger would be simpler and wrong: it can be seen before the change it counts commits, so a phone
 * could read the list too early and then wait for a change that had already happened.
 *
 * Membership carries approval, suspension, deletion and a hidden listing. Link rows (trades,
 * services, areas) are replaced, not edited, so their count and newest `created_at` move with
 * every change; projects, photos, covers and logos carry `updated_at`. Qualifications, prices and
 * staff checks have no line of their own: each of their writes touches the professional's row. A
 * change of no interest to the list only costs an extra read.
 */
@Injectable()
export class DiscoveryRevisionService {
  /** `until` is null while the read runs: everyone who asks meanwhile shares it, however slow. */
  private memo: { until: number | null; value: Promise<string> } | null = null;

  constructor(
    @Inject(DB) private readonly db: DbHandle,
    private readonly settings: SettingsService,
  ) {}

  current(): Promise<string> {
    const held = this.memo;
    if (held && (held.until === null || Date.now() < held.until)) return held.value;
    const value = this.read();
    const memo: { until: number | null; value: Promise<string> } = { until: null, value };
    this.memo = memo;
    value.then(
      () => {
        memo.until = Date.now() + REVISION_MEMO_MS;
      },
      (err: unknown) => {
        // A timeout is held for the time it asks for; any other failure is not kept.
        if (err instanceof ApiError && err.code === 'SERVICE_UNAVAILABLE')
          memo.until = Date.now() + REVISION_TIMEOUT_HOLD_S * 1000;
        else if (this.memo === memo) this.memo = null;
      },
    );
    return value;
  }

  private async read(): Promise<string> {
    const { statement_ms } = await this.settings.get(
      SETTING.discoveryTimeouts.key,
      SETTING.discoveryTimeouts.schema,
    );
    try {
      return await this.db.sql.begin('read only', async (tx) => {
        await tx`SELECT set_config('statement_timeout', ${String(statement_ms)}, true)`;
        const raw = (text: string) => tx.unsafe(text);
        const [row] = await tx<{ revision: string }[]>`
          WITH pub AS MATERIALIZED (
            SELECT pr.id, pr.updated_at, pr.cover_file_id, pr.logo_file_id
              FROM professionals pr JOIN users u ON u.id = pr.user_id
             WHERE ${raw(professionalPublicSql('pr', 'u'))}),
          proj AS MATERIALIZED (
            SELECT pp.id, pp.updated_at
              FROM portfolio_projects pp
              JOIN professionals pr ON pr.id = pp.professional_id
              JOIN users u ON u.id = pr.user_id
             WHERE ${raw(projectPublicSql('pp', 'pr', 'u'))})
          SELECT md5(concat_ws('|',
            (SELECT string_agg(id::text || ':' || extract(epoch FROM updated_at)::text, ',' ORDER BY id)
               FROM pub),
            (SELECT count(*)::text || ':' || extract(epoch FROM max(created_at))::text
               FROM professional_categories WHERE professional_id IN (SELECT id FROM pub)),
            (SELECT count(*)::text || ':' || extract(epoch FROM max(created_at))::text
               FROM professional_services WHERE professional_id IN (SELECT id FROM pub)),
            (SELECT count(*)::text || ':' || extract(epoch FROM max(created_at))::text
               FROM professional_localities WHERE professional_id IN (SELECT id FROM pub)),
            (SELECT count(*)::text || ':' || extract(epoch FROM max(updated_at))::text FROM proj),
            (SELECT count(*)::text || ':' || extract(epoch FROM max(greatest(pi.updated_at, f.updated_at)))::text
               FROM portfolio_images pi JOIN files f ON f.id = pi.file_id
              WHERE pi.project_id IN (SELECT id FROM proj) AND ${raw(readyImageSql('pi', 'f'))}),
            (SELECT extract(epoch FROM max(f.updated_at))::text
               FROM files f WHERE f.id IN (SELECT cover_file_id FROM pub UNION ALL
                                           SELECT logo_file_id FROM pub)),
            (SELECT count(*)::text || ':' || extract(epoch FROM max(updated_at))::text
               FROM categories WHERE status = 'active')
          )) AS revision`;
        return row!.revision;
      });
    } catch (err) {
      if ((err as { code?: string }).code === QUERY_CANCELED) {
        // In the details as well: the phone reads the wait from there (`live-marketplace.ts`).
        throw new ApiError(
          'SERVICE_UNAVAILABLE',
          { retry_after_s: REVISION_TIMEOUT_HOLD_S },
          undefined,
          { 'Retry-After': String(REVISION_TIMEOUT_HOLD_S) },
        );
      }
      throw err;
    }
  }
}
