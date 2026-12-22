import type { EnquiryLook, EnquiryLookInput } from '@tatva/contracts';
import { imagePublicSql, notBlockedSql } from '@tatva/db';
import type { Storage } from '@tatva/storage';
import { sql } from 'drizzle-orm';
import { ApiError } from '../../common/errors/api-error';
import { publicImage, type PublicFile } from '../discovery/images';
import type { Runner } from './conversation-views';

/**
 * INT-03 FR-6: the look a homeowner sends with an enquiry is one public photo and up to five
 * styles. Nothing else travels: no board, no other photo, no project field.
 */

/** A public photo whose professional is not blocked either way with `userId`. */
const photo = (userId: string, imageId: unknown) => sql`
  SELECT f.id, f.variants, f.variants_meta, pr.display_name AS by_name, pp.title
    FROM (SELECT ${userId}::uuid AS id) viewer
    JOIN portfolio_images pi ON pi.id = ${imageId}
    JOIN files f ON f.id = pi.file_id
    JOIN portfolio_projects pp ON pp.id = pi.project_id
    JOIN professionals pr ON pr.id = pp.professional_id
    JOIN users u ON u.id = pr.user_id
   WHERE ${sql.raw(imagePublicSql('pi', 'f', 'pp', 'pr', 'u'))}
     AND ${sql.raw(notBlockedSql('viewer.id', 'pr.user_id'))}`;

/** Writes the look in the enquiry's own transaction; a later enquiry replaces it. */
export async function attachLook(
  tx: Runner,
  me: string,
  conversationId: string,
  look: EnquiryLookInput,
): Promise<void> {
  if (look.portfolio_image_id) {
    const found = (await tx.execute(
      photo(me, look.portfolio_image_id),
    )) as unknown as PublicFile[];
    if (!found[0]) throw new ApiError('NOT_FOUND');
  }
  const styles = sql`ARRAY(SELECT id FROM styles WHERE id = ANY(ARRAY[${sql.join(
    (look.style_ids ?? []).map((i) => sql`${i}::uuid`),
    sql`, `,
  )}]::uuid[]))`;
  await tx.execute(sql`
    INSERT INTO conversation_looks (conversation_id, portfolio_image_id, style_ids, source)
    VALUES (${conversationId}, ${look.portfolio_image_id ?? null},
            ${look.style_ids?.length ? styles : sql`'{}'::uuid[]`}, ${look.source})
    ON CONFLICT (conversation_id) DO UPDATE
       SET portfolio_image_id = EXCLUDED.portfolio_image_id, style_ids = EXCLUDED.style_ids,
           source = EXCLUDED.source, created_at = now()`);
}

/** For a participant the caller has already checked. 404 when nothing was sent. */
export async function readLook(
  db: Runner,
  storage: Storage,
  viewerId: string,
  conversationId: string,
): Promise<EnquiryLook> {
  const [row] = (await db.execute(sql`
    SELECT portfolio_image_id, source,
           ARRAY(SELECT st.name FROM unnest(l.style_ids) WITH ORDINALITY AS s(id, n)
                   JOIN styles st ON st.id = s.id ORDER BY s.n) AS styles
      FROM conversation_looks l WHERE l.conversation_id = ${conversationId}`)) as unknown as {
    portfolio_image_id: string | null;
    source: EnquiryLook['source'];
    styles: string[];
  }[];
  if (!row) throw new ApiError('NOT_FOUND');
  let image: EnquiryLook['image'] = null;
  let credit: string | null = null;
  if (row.portfolio_image_id) {
    const [f] = (await db.execute(
      photo(viewerId, row.portfolio_image_id),
    )) as unknown as (PublicFile & { by_name: string; title: string })[];
    if (f) {
      image = await publicImage(storage, f, 'thumb', `Work by ${f.by_name}`);
      credit = `Photo: ${f.by_name}, ${f.title}`;
    }
  }
  return { source: row.source, styles: row.styles, image, credit };
}
