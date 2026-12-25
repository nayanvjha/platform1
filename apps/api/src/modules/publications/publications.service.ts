import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  displayNameProblem,
  PUBLICATION_MIN_ITEMS,
  PUBLICATION_STATEMENT_VERSION,
  PUBLICATION_STATEMENTS,
  type Publication,
  type PublicationList,
  type PublicItem,
  type PublicPublication,
  type PublishBoard,
} from '@tatva/contracts';
import { screenPublic } from '@tatva/core';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import { DB } from '../../infra/infra.module';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { canonicalContent, checkTicked, type BoardItemRow } from './eligibility';

interface PublicationRow {
  id: string;
  item_kind: 'board';
  item_id: string;
  title: string;
  display_name: string;
  statement_version: string;
  status: 'published' | 'held' | 'withdrawn';
  published_at: string;
  withdrawn_at: string | null;
  item_count: number;
}

const ISO = (c: string) =>
  sql.raw(`to_char(${c} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`);
const COLUMNS = sql`p.id, p.item_kind, p.item_id, p.title, p.display_name, p.statement_version, p.status,
  ${ISO('p.published_at')} AS published_at, ${ISO('p.withdrawn_at')} AS withdrawn_at,
  (SELECT count(*)::int FROM publication_items i WHERE i.publication_id = p.id) AS item_count`;

const toPublication = (r: PublicationRow): Publication => ({
  id: r.id,
  kind: r.item_kind,
  item_id: r.item_id,
  status: r.status,
  title: r.title,
  display_name: r.display_name,
  item_count: r.item_count,
  statement_version: r.statement_version,
  published_at: r.published_at,
  withdrawn_at: r.withdrawn_at,
  share_path: `/p/${r.id}`,
});

/**
 * PT-08 publishing with rights. Member routes need both `mvx_publish_v2` and `mvx_member_publish`;
 * either off answers 404, so nothing is discoverable. The owner is checked in the query itself
 * (another member's board or publication is 404, never 403). The public read answers one 404 for
 * every page that is private, held, withdrawn, unknown or switched off, and re-checks the owner's
 * state and the board at every read, so a deleted board or a suspended owner hides at once.
 */
@Injectable()
export class PublicationsService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly flags: FeatureFlagsService,
    private readonly idempotency: IdempotencyService,
  ) {}

  private get db() {
    return this.handle.db;
  }

  private async assertOn(): Promise<void> {
    await this.flags.assertOn('mvx_publish_v2');
    await this.flags.assertOn('mvx_member_publish');
  }

  /** POST /publications: the ticked items of the caller's own board. */
  async publish(
    actor: UserActor,
    body: PublishBoard,
    key: string | undefined,
  ): Promise<{ status: number; body: Publication; replayed: boolean }> {
    await this.assertOn();
    const me = actor.userId;
    // The statement must be the one on offer: a client holding an older text cannot confirm it.
    const statement = PUBLICATION_STATEMENTS[body.statement_version];
    if (!statement || body.statement_version !== PUBLICATION_STATEMENT_VERSION) {
      throw new ApiError('VALIDATION_FAILED', {
        fields: [{ path: 'statement_version', rule: 'statement_unknown' }],
      });
    }
    if (displayNameProblem(body.display_name) || screenPublic(body.display_name) !== null) {
      throw new ApiError('VALIDATION_FAILED', {
        fields: [{ path: 'display_name', rule: 'contact_detail' }],
      });
    }
    return this.db.transaction((tx) =>
      this.idempotency.run(
        tx,
        { userId: me, scope: 'POST /publications', key, body },
        async () => {
          const [board] = (await tx.execute(sql`
            SELECT id, name FROM boards
             WHERE id = ${body.board_id} AND owner_user_id = ${me} AND deleted_at IS NULL
             FOR UPDATE`)) as unknown as { id: string; name: string }[];
          if (!board) throw new ApiError('BOARD_NOT_FOUND');
          // The board's name is the title of the public page.
          if (screenPublic(board.name) !== null) {
            throw new ApiError('VALIDATION_FAILED', {
              fields: [{ path: 'title', rule: 'contact_detail' }],
            });
          }
          const rows = (await tx.execute(sql`
            SELECT id, kind::text AS kind, true AS state_ok, note_text, swatch, label_text,
                   added_by_user_id
              FROM board_items
             WHERE board_id = ${board.id} AND id IN (${sql.join(
               body.item_ids.map((i) => sql`${i}::uuid`),
               sql`, `,
             )})
             ORDER BY sort_order, created_at, id`)) as unknown as BoardItemRow[];
          const { eligible, refused } = checkTicked(body.item_ids, rows, me);
          if (refused.length > 0) {
            throw new ApiError('CANNOT_PUBLISH', { reason: 'ineligible', items: refused });
          }
          if (eligible.length < PUBLICATION_MIN_ITEMS) {
            throw new ApiError('CANNOT_PUBLISH', {
              reason: 'too_few_items',
              minimum: PUBLICATION_MIN_ITEMS,
            });
          }
          const live = (await tx.execute(sql`
            SELECT 1 FROM publications
             WHERE item_kind = 'board' AND item_id = ${board.id} AND status <> 'withdrawn'`)) as unknown as unknown[];
          if (live.length > 0)
            throw new ApiError('CANNOT_PUBLISH', { reason: 'already_published' });

          const title = board.name.trim().slice(0, 80);
          const name = body.display_name.trim();
          const hash = createHash('sha256')
            .update(
              JSON.stringify([
                canonicalContent(eligible.map((e) => e.content)),
                title,
                name,
                body.statement_version,
              ]),
            )
            .digest('hex');
          const [pub] = (await tx.execute(sql`
            INSERT INTO publications (item_kind, item_id, owner_user_id, title, display_name,
                                      statement_version, content_sha256)
            VALUES ('board', ${board.id}, ${me}, ${title}, ${name}, ${body.statement_version},
                    ${hash})
            RETURNING id`)) as unknown as { id: string }[];
          for (const [index, e] of eligible.entries()) {
            await tx.execute(sql`
              INSERT INTO publication_items (publication_id, item_ref, sort_order, content)
              VALUES (${pub!.id}, ${e.id}, ${index}, ${JSON.stringify(e.content)}::jsonb)`);
          }
          await this.event(tx, pub!.id, 'published', me);
          return {
            status: 201,
            resourceType: 'publication',
            resourceId: pub!.id,
            body: await this.one(tx, pub!.id, me),
          };
        },
        (_type, id) => this.one(tx, id, me),
      ),
    );
  }

  private async event(
    tx: Tx,
    publicationId: string,
    kind: 'published' | 'withdrawn',
    actor: string,
  ): Promise<void> {
    await tx.execute(sql`
      INSERT INTO publication_events (publication_id, kind, actor_user_id)
      VALUES (${publicationId}, ${kind}, ${actor})`);
  }

  private async one(runner: Pick<Tx, 'execute'>, id: string, me: string): Promise<Publication> {
    const [row] = (await runner.execute(sql`
      SELECT ${COLUMNS} FROM publications p
       WHERE p.id = ${id} AND p.owner_user_id = ${me}`)) as unknown as PublicationRow[];
    if (!row) throw new ApiError('NOT_FOUND');
    return toPublication(row);
  }

  async get(actor: UserActor, id: string): Promise<Publication> {
    await this.assertOn();
    return this.one(this.db, id, actor.userId);
  }

  async list(actor: UserActor): Promise<PublicationList> {
    await this.assertOn();
    const rows = (await this.db.execute(sql`
      SELECT ${COLUMNS} FROM publications p
       WHERE p.owner_user_id = ${actor.userId}
       ORDER BY p.published_at DESC, p.id LIMIT 50`)) as unknown as PublicationRow[];
    return { data: rows.map(toPublication) };
  }

  /** POST /publications/{id}/withdraw: hides the page at once; the proof stays. Repeat is safe. */
  async withdraw(actor: UserActor, id: string): Promise<Publication> {
    await this.assertOn();
    const me = actor.userId;
    return this.db.transaction(async (tx) => {
      const done = (await tx.execute(sql`
        UPDATE publications SET status = 'withdrawn', withdrawn_at = now()
         WHERE id = ${id} AND owner_user_id = ${me} AND status <> 'withdrawn'
        RETURNING id`)) as unknown as unknown[];
      if (done.length > 0) await this.event(tx, id, 'withdrawn', me);
      return this.one(tx, id, me);
    });
  }

  /**
   * GET /publications/{id}/public (no sign-in). Re-checks at every read: the page is published, the
   * owner is active and the board still exists. Anything else is the one 404.
   */
  async publicRead(id: string): Promise<PublicPublication> {
    try {
      await this.assertOn();
    } catch {
      throw new ApiError('NOT_FOUND');
    }
    const [row] = (await this.db.execute(sql`
      SELECT p.id, p.item_kind, p.title, p.display_name, ${ISO('p.published_at')} AS published_at
        FROM publications p
        JOIN users u ON u.id = p.owner_user_id AND u.status = 'active'
        JOIN boards b ON b.id = p.item_id AND b.deleted_at IS NULL
       WHERE p.id = ${id} AND p.status = 'published'`)) as unknown as {
      id: string;
      item_kind: 'board';
      title: string;
      display_name: string;
      published_at: string;
    }[];
    if (!row) throw new ApiError('NOT_FOUND');
    const items = (await this.db.execute(sql`
      SELECT content FROM publication_items WHERE publication_id = ${id}
       ORDER BY sort_order`)) as unknown as { content: PublicItem }[];
    return {
      id: row.id,
      kind: row.item_kind,
      title: row.title,
      display_name: row.display_name,
      published_at: row.published_at,
      items: items.map((i) => i.content),
    };
  }
}
