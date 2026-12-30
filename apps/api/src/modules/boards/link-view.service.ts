import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { BoardLinkItem, BoardLinkView } from '@tatva/contracts';
import type { Storage } from '@tatva/storage';
import { sql } from 'drizzle-orm';
import { ApiError } from '../../common/errors/api-error';
import { STORAGE } from '../../infra/infra.module';
import { LibraryReader } from '../library/library-reader';
import { rightsHoldStandsSql } from '../safety/removal-sql';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { BoardAccess } from './board-access';
import { loadItems, readExtras, readProducts, toItem } from './views';

const BLANK: BoardLinkItem = {
  kind: 'words',
  title: null,
  by: null,
  image: null,
  label: null,
  credit: null,
  note: null,
  colour: null,
};

/**
 * PT-05 FR-6 "Anyone with the link views": the board as a signed-out person reads it. Only what is
 * already public, and the board's own words: a private picture is named, never shown.
 */
@Injectable()
export class BoardLinkViewService {
  constructor(
    private readonly access: BoardAccess,
    private readonly flags: FeatureFlagsService,
    private readonly library: LibraryReader,
    @Inject(STORAGE) private readonly storage: Storage,
  ) {}

  /** Unknown, stopped, expired, deleted, held and a closed account all read the same 404. */
  async view(token: string): Promise<BoardLinkView> {
    await this.access.assertOn();
    await this.flags.assertOn('mvx_board_link_view');
    const db = this.access.db.db;
    const hash = createHash('sha256').update(token).digest('hex');
    const [board] = (await db.execute(sql`
      SELECT b.id, b.name, b.owner_user_id,
             to_char(l.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS expires_at
        FROM board_invite_links l
        JOIN boards b ON b.id = l.board_id AND b.deleted_at IS NULL AND b.privacy = 'link'
        JOIN users u ON u.id = b.owner_user_id AND u.status = 'active'
       WHERE l.token_hash = ${hash} AND l.revoked_at IS NULL AND l.expires_at > now()
         AND NOT ${rightsHoldStandsSql('board', sql`b.id`)}`)) as unknown as {
      id: string;
      name: string;
      owner_user_id: string;
      expires_at: string;
    }[];
    if (!board) throw new ApiError('BOARD_NOT_FOUND');

    const placed: { order: number; item: BoardLinkItem }[] = [];
    for (const row of await loadItems(db, board.owner_user_id, [board.id])) {
      const i = await toItem(row, this.storage);
      const item = this.plain(i);
      // Words Tatva AI wrote carry their label too (the frozen snapshot shape leaves the mark out).
      if (
        item.kind === 'note' &&
        (row.snapshot as { made_with_ai?: unknown })?.made_with_ai === true
      )
        item.label = 'made_with_ai';
      placed.push({ order: i.sort_order, item });
    }
    const extras = await readExtras(db, board.id, (ids) => this.library.designs(ids));
    for (const l of extras.library_items) {
      const d = l.design;
      placed.push({
        order: l.sort_order,
        item: d
          ? {
              ...BLANK,
              kind: 'picture',
              title: d.title,
              by: d.source_name,
              image: {
                url: d.image.display,
                width: d.image.width,
                height: d.image.height,
                alt: d.image.alt,
              },
              label:
                d.label === 'ai_concept'
                  ? 'made_with_ai'
                  : d.label === 'product_photo'
                    ? 'product_photo'
                    : null,
              credit: d.attribution,
            }
          : { ...BLANK, title: 'An idea that is no longer available' },
      });
    }
    // A product's picture is for members (its supplier's permission): its saved name only.
    for (const p of (await readProducts(db, board.id, () => Promise.resolve([]))).product_items) {
      placed.push({
        order: p.sort_order,
        item: {
          ...BLANK,
          title: p.snapshot.title ?? 'A product',
          by: p.snapshot.professional_name,
        },
      });
    }
    placed.sort((a, b) => a.order - b.order);
    return { name: board.name, expires_at: board.expires_at, items: placed.map((p) => p.item) };
  }

  private plain(i: Awaited<ReturnType<typeof toItem>>): BoardLinkItem {
    if (i.idea) {
      const { url, width, height, alt } = i.idea.image;
      return {
        ...BLANK,
        kind: 'picture',
        title: i.snapshot.title,
        by: i.idea.professional.display_name,
        image: { url, width, height, alt },
        label: i.is_sample ? 'sample' : null,
      };
    }
    if (i.kind === 'note') return { ...BLANK, kind: 'note', note: i.note_text };
    if (i.swatch) return { ...BLANK, kind: 'colour', title: i.swatch.name, colour: i.swatch.hex };
    if (i.kind === 'idea') return { ...BLANK, title: 'An idea that is no longer available' };
    if (i.kind === 'ai_design') return { ...BLANK, title: 'A private Tatva AI design' };
    if (i.kind === 'own_photo') return { ...BLANK, title: 'A private photo' };
    return { ...BLANK, title: 'Something you can see in the Tatva app' };
  }
}
