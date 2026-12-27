import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  displayNameProblem,
  type EditPublishedBoard,
  PUBLICATION_CONCEPT_LABEL,
  PUBLICATION_CONCEPT_STATEMENT_VERSION,
  PUBLICATION_MIN_ITEMS,
  PUBLICATION_STATEMENT_VERSION,
  PUBLICATION_STATEMENTS,
  PUBLISHED_CONCEPTS_PAGE,
  type Publication,
  type PublicationKind,
  type PublicationList,
  type PublicItem,
  type PublicPublication,
  type PublishBoard,
  type PublishConcept,
  type PublishedConceptList,
  type PublishedConceptsQuery,
  type PublishRequest,
} from '@tatva/contracts';
import { screenPublic } from '@tatva/core';
import type { DbHandle, schema } from '@tatva/db';
import type { Storage } from '@tatva/storage';
import { sql } from 'drizzle-orm';
import type { Actor } from '../../common/access/access.guard';
import type { UserActor } from '../../common/access/current-user.decorator';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { IdempotencyService } from '../../common/idempotency/idempotency.service';
import {
  decodeCursor,
  encodeCursor,
  inputHash,
  type CursorPosition,
} from '../../common/pagination/cursor';
import { ENV, type Env } from '../../config/env';
import { DB, STORAGE } from '../../infra/infra.module';
import { assertAiOutputReleasable } from '../ai/output-review';
import { notBlocked } from '../community/follows.service';
import { publicImage } from '../discovery/images';
import { andNotReported } from '../safety/reported-sql';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { canonicalContent, checkTicked, type BoardItemRow } from './eligibility';
import { rightsHoldStandsSql } from '../safety/removal-sql';
import { publicationHeld } from './held';

interface PublicationRow {
  id: string;
  item_kind: PublicationKind;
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

/** A concept's picture as it is read again each time it is shown. */
interface PictureRow {
  file_id: string;
  variants: schema.FileVariants;
  variants_meta: schema.FileVariantsMeta;
}

/**
 * The live picture `f` behind a published concept `p`: its version and design still exist, it was made
 * with Tatva AI, and its file is clean and passed its check. A takedown or a deletion hides it at the
 * next read.
 */
const CONCEPT_JOINS = sql`
  JOIN redesign_versions v ON v.id = p.item_id AND v.made_with_ai AND v.deleted_at IS NULL
  JOIN design_projects d ON d.id = v.project_id AND d.deleted_at IS NULL
                        AND d.owner_user_id = p.owner_user_id
  JOIN files f ON f.id = v.file_id AND f.deleted_at IS NULL AND f.scan_status = 'clean'
              AND f.exif_stripped AND f.moderation_status = 'approved'`;

/** What a page shows, frozen: the items in order, its title, and their stable text for the hash. */
interface Content {
  itemId: string;
  title: string;
  items: { ref: string; content: object }[];
  canonical: string;
}

/** The proof of exactly what was shown: the content, title, name and statement in one hash (FR-4). */
function proofHash(
  body: { display_name: string; statement_version: string },
  what: Content,
): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        what.canonical,
        what.title,
        body.display_name.trim(),
        body.statement_version,
      ]),
    )
    .digest('hex');
}

/** The items of page `p` as a proof keeps them. */
const PAGE_ITEMS = sql`coalesce((
  SELECT jsonb_agg(jsonb_build_object('ref', i.item_ref, 'content', i.content) ORDER BY i.sort_order)
    FROM publication_items i WHERE i.publication_id = p.id), '[]'::jsonb)`;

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
 * PT-08 publishing with rights: a board's ticked items, or one Tatva AI picture (`ai_concept`), which
 * always carries its label and is listed only by `concepts`. Member routes need both `mvx_publish_v2` and `mvx_member_publish`;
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
    @Inject(STORAGE) private readonly storage: Storage,
    @Inject(ENV) env: Env,
  ) {
    this.cursorKey = env.DISCOVERY_CURSOR_KEY
      ? Buffer.from(env.DISCOVERY_CURSOR_KEY, 'base64')
      : null;
  }

  private readonly cursorKey: Buffer | null;

  private get db() {
    return this.handle.db;
  }

  private async assertOn(): Promise<void> {
    await this.flags.assertOn('mvx_publish_v2');
    await this.flags.assertOn('mvx_member_publish');
  }

  /** POST /publications: the ticked items of the caller's own board, or their own concept. */
  async publish(
    actor: UserActor,
    body: PublishRequest,
    key: string | undefined,
  ): Promise<{ status: number; body: Publication; replayed: boolean }> {
    await this.assertOn();
    const me = actor.userId;
    this.checkWords(body.kind, body);
    return this.db.transaction((tx) =>
      this.idempotency.run(
        tx,
        { userId: me, scope: 'POST /publications', key, body },
        async () => {
          const id =
            body.kind === 'board'
              ? await this.publishBoard(tx, me, body)
              : await this.publishConcept(tx, me, body);
          await this.event(tx, id, 'published', me);
          return {
            status: 201,
            resourceType: 'publication',
            resourceId: id,
            body: await this.one(tx, id, me),
          };
        },
        (_type, id) => this.one(tx, id, me),
      ),
    );
  }

  /** The statement on offer now, and a display name without contact details; anything else is 400. */
  private checkWords(
    kind: PublicationKind,
    body: { statement_version: string; display_name: string },
  ): void {
    // The statement must be the one on offer: a client holding an older text cannot confirm it.
    const statement = PUBLICATION_STATEMENTS[body.statement_version];
    const offered =
      kind === 'board' ? PUBLICATION_STATEMENT_VERSION : PUBLICATION_CONCEPT_STATEMENT_VERSION;
    if (!statement || body.statement_version !== offered) {
      throw new ApiError('VALIDATION_FAILED', {
        fields: [{ path: 'statement_version', rule: 'statement_unknown' }],
      });
    }
    if (displayNameProblem(body.display_name) || screenPublic(body.display_name) !== null) {
      throw new ApiError('VALIDATION_FAILED', {
        fields: [{ path: 'display_name', rule: 'contact_detail' }],
      });
    }
  }

  private async publishBoard(tx: Tx, me: string, body: PublishBoard): Promise<string> {
    const what = await this.boardContent(tx, me, body.board_id, body.item_ids);
    await this.assertNotLive(tx, 'board', what.itemId);
    return this.store(tx, me, body, what);
  }

  /** The ticked items of the caller's own board, frozen as they are now; one refusal refuses all. */
  private async boardContent(
    tx: Tx,
    me: string,
    boardId: string,
    itemIds: readonly string[],
  ): Promise<Content> {
    const [board] = (await tx.execute(sql`
      SELECT id, name FROM boards
       WHERE id = ${boardId} AND owner_user_id = ${me} AND deleted_at IS NULL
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
         itemIds.map((i) => sql`${i}::uuid`),
         sql`, `,
       )})
       ORDER BY sort_order, created_at, id`)) as unknown as BoardItemRow[];
    const { eligible, refused } = checkTicked(itemIds, rows, me);
    if (refused.length > 0) {
      throw new ApiError('CANNOT_PUBLISH', { reason: 'ineligible', items: refused });
    }
    if (eligible.length < PUBLICATION_MIN_ITEMS) {
      throw new ApiError('CANNOT_PUBLISH', {
        reason: 'too_few_items',
        minimum: PUBLICATION_MIN_ITEMS,
      });
    }
    return {
      itemId: board.id,
      title: board.name.trim().slice(0, 80),
      items: eligible.map((e) => ({ ref: e.id, content: e.content })),
      canonical: canonicalContent(eligible.map((e) => e.content)),
    };
  }

  /**
   * PUT /publications/{id}/items (FR-8): the owner changes what a published board shows. The page keeps
   * its id, so its link stays the same. The items, the statement and the name are given again in full and
   * become a new proof; the proof of what was shown before is kept. A page that is withdrawn, held or
   * under review is not edited, so an edit never puts a hidden page back.
   */
  async edit(
    actor: UserActor,
    id: string,
    body: EditPublishedBoard,
    key: string | undefined,
  ): Promise<{ status: number; body: Publication; replayed: boolean }> {
    await this.assertOn();
    const me = actor.userId;
    this.checkWords('board', body);
    return this.db.transaction((tx) =>
      this.idempotency.run(
        tx,
        { userId: me, scope: `PUT /publications/${id}/items`, key, body },
        async () => {
          // Locked, so an edit and a withdraw or a hold at the same moment follow one another.
          const [pub] = (await tx.execute(sql`
            SELECT p.item_kind, p.item_id, p.status, ${publicationHeld(sql`p.id`)} AS held
              FROM publications p WHERE p.id = ${id} AND p.owner_user_id = ${me}
               FOR UPDATE`)) as unknown as {
            item_kind: PublicationKind;
            item_id: string;
            status: PublicationRow['status'];
            held: boolean;
          }[];
          if (!pub) throw new ApiError('NOT_FOUND');
          if (pub.item_kind !== 'board')
            throw new ApiError('CANNOT_PUBLISH', { reason: 'not_a_board' });
          if (pub.held || pub.status === 'held')
            throw new ApiError('CANNOT_PUBLISH', { reason: 'under_review' });
          if (pub.status !== 'published')
            throw new ApiError('CANNOT_PUBLISH', { reason: 'not_live' });
          const what = await this.boardContent(tx, me, pub.item_id, body.item_ids);
          await this.keepFirstProof(tx, id);
          await tx.execute(sql`
            UPDATE publications
               SET title = ${what.title}, display_name = ${body.display_name.trim()},
                   statement_version = ${body.statement_version},
                   content_sha256 = ${proofHash(body, what)}
             WHERE id = ${id}`);
          await tx.execute(sql`DELETE FROM publication_items WHERE publication_id = ${id}`);
          await this.storeItems(tx, id, what);
          await this.proof(tx, id, me);
          await this.event(tx, id, 'edited', me);
          return {
            status: 200,
            resourceType: 'publication',
            resourceId: id,
            body: await this.one(tx, id, me),
          };
        },
        (_type, found) => this.one(tx, found, me),
      ),
    );
  }

  /**
   * FR-1 and FR-5: one of the caller's own Tatva AI pictures. Another person's version is 404; one that
   * staff have not cleared is refused (D-ARD-20), as every other way of showing it to someone is.
   */
  private async publishConcept(tx: Tx, me: string, body: PublishConcept): Promise<string> {
    if (screenPublic(body.title) !== null) {
      throw new ApiError('VALIDATION_FAILED', {
        fields: [{ path: 'title', rule: 'contact_detail' }],
      });
    }
    const [v] = (await tx.execute(sql`
      SELECT v.id, v.made_with_ai, f.id AS file_id, f.sha256, f.purpose::text AS purpose,
             f.moderation_status::text AS moderation,
             (f.scan_status = 'clean' AND f.exif_stripped AND f.moderation_status = 'approved'
              AND f.variants ? 'display') AS ready
        FROM redesign_versions v
        JOIN design_projects d ON d.id = v.project_id AND d.deleted_at IS NULL
        JOIN files f ON f.id = v.file_id AND f.deleted_at IS NULL
       WHERE v.id = ${body.version_id} AND v.deleted_at IS NULL AND d.owner_user_id = ${me}
         FOR UPDATE OF v`)) as unknown as {
      id: string;
      made_with_ai: boolean;
      file_id: string;
      sha256: string | null;
      purpose: string;
      moderation: string;
      ready: boolean;
    }[];
    if (!v) throw new ApiError('NOT_FOUND');
    // The member's own photo is not a concept, and this is the only thing the statement covers.
    if (!v.made_with_ai) throw new ApiError('CANNOT_PUBLISH', { reason: 'not_a_concept' });
    assertAiOutputReleasable(v.purpose, v.moderation);
    if (!v.ready) throw new ApiError('CANNOT_PUBLISH', { reason: 'not_ready' });
    await this.assertNotLive(tx, 'ai_concept', v.id);
    const content = {
      kind: 'picture',
      label: PUBLICATION_CONCEPT_LABEL,
      file_id: v.file_id,
      sha256: v.sha256,
    };
    return this.store(tx, me, body, {
      itemId: v.id,
      title: body.title,
      items: [{ ref: v.file_id, content }],
      canonical: JSON.stringify([content]),
    });
  }

  private async assertNotLive(tx: Tx, kind: PublicationKind, itemId: string): Promise<void> {
    const live = (await tx.execute(sql`
      SELECT 1 FROM publications
       WHERE item_kind = ${kind} AND item_id = ${itemId} AND status <> 'withdrawn'`)) as unknown as unknown[];
    if (live.length > 0) throw new ApiError('CANNOT_PUBLISH', { reason: 'already_published' });
    // PT-10: withdrawing a page that reports or staff hold is no way to put it up again.
    const held = (await tx.execute(sql`
      SELECT 1 FROM publications p
       WHERE p.item_kind = ${kind} AND p.item_id = ${itemId} AND ${publicationHeld(sql`p.id`)}`)) as unknown as unknown[];
    if (held.length > 0) throw new ApiError('CANNOT_PUBLISH', { reason: 'under_review' });
    if (kind !== 'board') return;
    // PT-10 FR-6: nor is publishing it while a rights case holds the board itself.
    const [rights] = (await tx.execute(
      sql`SELECT ${rightsHoldStandsSql('board', sql`${itemId}::uuid`)} AS held`,
    )) as unknown as { held: boolean }[];
    if (rights?.held) throw new ApiError('CANNOT_PUBLISH', { reason: 'under_review' });
  }

  /** The frozen items with their proof: the content, title, name and statement in one hash (FR-4). */
  private async store(tx: Tx, me: string, body: PublishRequest, what: Content): Promise<string> {
    const [pub] = (await tx.execute(sql`
      INSERT INTO publications (item_kind, item_id, owner_user_id, title, display_name,
                                statement_version, content_sha256)
      VALUES (${body.kind}, ${what.itemId}, ${me}, ${what.title}, ${body.display_name.trim()},
              ${body.statement_version}, ${proofHash(body, what)})
      RETURNING id`)) as unknown as { id: string }[];
    await this.storeItems(tx, pub!.id, what);
    await this.proof(tx, pub!.id, me);
    return pub!.id;
  }

  private async storeItems(tx: Tx, publicationId: string, what: Content): Promise<void> {
    for (const [index, item] of what.items.entries()) {
      await tx.execute(sql`
        INSERT INTO publication_items (publication_id, item_ref, sort_order, content)
        VALUES (${publicationId}, ${item.ref}, ${index}, ${JSON.stringify(item.content)}::jsonb)`);
    }
  }

  /** FR-8: the proof of the page exactly as its rows stand now, after every earlier one. */
  private async proof(tx: Tx, publicationId: string, actor: string): Promise<void> {
    await tx.execute(sql`
      INSERT INTO publication_proofs (publication_id, revision, title, display_name, statement_version,
                                      content_sha256, items, actor_user_id)
      SELECT p.id, (SELECT coalesce(max(x.revision), 0) + 1 FROM publication_proofs x
                     WHERE x.publication_id = p.id),
             p.title, p.display_name, p.statement_version, p.content_sha256, ${PAGE_ITEMS}, ${actor}
        FROM publications p WHERE p.id = ${publicationId}`);
  }

  /** A page published by an older build while 0410 was rolling out has no proof row yet. */
  private async keepFirstProof(tx: Tx, publicationId: string): Promise<void> {
    await tx.execute(sql`
      INSERT INTO publication_proofs (publication_id, revision, title, display_name, statement_version,
                                      content_sha256, items, actor_user_id, at)
      SELECT p.id, 1, p.title, p.display_name, p.statement_version, p.content_sha256, ${PAGE_ITEMS},
             p.owner_user_id, p.published_at
        FROM publications p WHERE p.id = ${publicationId}
         AND NOT EXISTS (SELECT 1 FROM publication_proofs x WHERE x.publication_id = p.id)`);
  }

  private async event(
    tx: Tx,
    publicationId: string,
    kind: 'published' | 'withdrawn' | 'edited',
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

  async list(actor: UserActor, kind: PublicationKind): Promise<PublicationList> {
    await this.assertOn();
    const rows = (await this.db.execute(sql`
      SELECT ${COLUMNS} FROM publications p
       WHERE p.owner_user_id = ${actor.userId} AND p.item_kind = ${kind}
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

  private async picture(row: PictureRow, alt: string) {
    const image = await publicImage(
      this.storage,
      { id: row.file_id, variants: row.variants, variants_meta: row.variants_meta },
      'display',
      alt,
    );
    return image ? { url: image.url, width: image.width, height: image.height } : null;
  }

  /**
   * GET /publications/{id}/public (no sign-in). Re-checks at every read: the page is published, the
   * owner is active and the board or picture may still be shown. Anything else is the one 404.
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
        LEFT JOIN boards b ON p.item_kind = 'board' AND b.id = p.item_id AND b.deleted_at IS NULL
       WHERE p.id = ${id} AND p.status = 'published'
         AND (p.item_kind = 'ai_concept' OR b.id IS NOT NULL)`)) as unknown as {
      id: string;
      item_kind: PublicationKind;
      title: string;
      display_name: string;
      published_at: string;
    }[];
    if (!row) throw new ApiError('NOT_FOUND');
    return {
      id: row.id,
      kind: row.item_kind,
      title: row.title,
      display_name: row.display_name,
      published_at: row.published_at,
      items:
        row.item_kind === 'board' ? await this.boardItems(id) : [await this.conceptItem(id, row)],
    };
  }

  private async boardItems(id: string): Promise<PublicItem[]> {
    const items = (await this.db.execute(sql`
      SELECT content FROM publication_items WHERE publication_id = ${id}
       ORDER BY sort_order`)) as unknown as { content: PublicItem }[];
    return items.map((i) => i.content);
  }

  /** The picture that was published: a version whose file is no longer that one shows nothing. */
  private async conceptItem(id: string, row: { title: string }): Promise<PublicItem> {
    const [file] = (await this.db.execute(sql`
      SELECT f.id AS file_id, f.variants, f.variants_meta
        FROM publications p ${CONCEPT_JOINS}
        JOIN publication_items i ON i.publication_id = p.id AND i.item_ref = f.id
       WHERE p.id = ${id}`)) as unknown as PictureRow[];
    const image = file ? await this.picture(file, row.title) : null;
    if (!image) throw new ApiError('NOT_FOUND');
    return { kind: 'picture', label: PUBLICATION_CONCEPT_LABEL, ...image };
  }

  /**
   * GET /publications/concepts (FR-5): the only list a member's concept is in. People who blocked each
   * other do not see each other's.
   */
  async concepts(
    actor: Actor | undefined,
    query: PublishedConceptsQuery,
  ): Promise<PublishedConceptList> {
    await this.assertOn();
    const key = this.cursorKey;
    if (!key) throw new ApiError('SERVICE_UNAVAILABLE');
    const hash = inputHash({ scope: 'published_concepts', room: query.room ?? null });
    const after: CursorPosition | null = query.cursor
      ? decodeCursor(key, query.cursor, hash)
      : null;
    if (after && typeof after.k[0] !== 'string') throw new ApiError('INVALID_CURSOR');
    const viewer = actor?.kind === 'user' ? actor.userId : null;
    const rows = (await this.db.execute(sql`
      SELECT p.id, p.title, p.display_name, ${ISO('p.published_at')} AS published_at,
             p.published_at::text AS published_k, f.id AS file_id, f.variants, f.variants_meta
        FROM publications p
        JOIN users u ON u.id = p.owner_user_id AND u.status = 'active' ${CONCEPT_JOINS}
        JOIN publication_items i ON i.publication_id = p.id AND i.item_ref = f.id
       WHERE p.item_kind = 'ai_concept' AND p.status = 'published' AND f.variants ? 'display'
         ${query.room ? sql`AND d.room_type = ${query.room}::room_type` : sql``}
         ${after ? sql`AND (p.published_at, p.id) < (${after.k[0]}::timestamptz, ${after.id}::uuid)` : sql``}
         ${viewer ? sql`AND ${notBlocked(viewer, 'p.owner_user_id')}` : sql``}
         ${andNotReported(viewer, 'publication', sql`p.id`)}
       ORDER BY p.published_at DESC, p.id DESC
       LIMIT ${PUBLISHED_CONCEPTS_PAGE + 1}`)) as unknown as (PictureRow & {
      id: string;
      title: string;
      display_name: string;
      published_at: string;
      published_k: string;
    })[];
    const page = rows.slice(0, PUBLISHED_CONCEPTS_PAGE);
    const data = await Promise.all(
      page.map(async (r) => {
        const image = await this.picture(r, r.title);
        return image
          ? [
              {
                id: r.id,
                title: r.title,
                display_name: r.display_name,
                label: PUBLICATION_CONCEPT_LABEL,
                published_at: r.published_at,
                image,
              },
            ]
          : [];
      }),
    );
    const last = page.at(-1);
    return {
      data: data.flat(),
      next_cursor:
        rows.length > PUBLISHED_CONCEPTS_PAGE && last
          ? encodeCursor(key, { k: [last.published_k], id: last.id }, hash)
          : null,
    };
  }
}
