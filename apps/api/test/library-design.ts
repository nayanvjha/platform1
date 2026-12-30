import { randomUUID } from 'node:crypto';
import { LIBRARY_HOLDER_USER_ID } from '@tatva/db';
import { keys } from '@tatva/storage';
import type { Harness } from './harness';

/** A published library design of one room (no storage objects: none are read). */
export async function publishedLibraryDesign(
  h: Harness,
  title: string,
  room: string,
): Promise<string> {
  const [source] = await h.db.sql<{ id: string }[]>`
    INSERT INTO content_sources (channel, name) VALUES ('tatva_editorial', 'Tatva editorial') RETURNING id`;
  const [licence] = await h.db.sql<{ id: string }[]>`
    INSERT INTO content_licences (source_id, licence_type, rights_holder, allowed_commercial, allowed_edit,
                                  attribution_required, attribution_text, starts_at, review_due_at)
    VALUES (${source!.id}, 'tatva-assignment', 'Tatva Environment', true, true, true,
            'Photo for Tatva (test image)', now() - interval '30 days', now() + interval '180 days')
    RETURNING id`;
  const fileId = randomUUID();
  const variants = {
    original: keys.variant(fileId, 'original'),
    display: keys.variant(fileId, 'display'),
    thumb: keys.variant(fileId, 'thumb'),
  };
  const meta = {
    display: { w: 2048, h: 1365, bytes: 1000 },
    thumb: { w: 480, h: 320, bytes: 100 },
  };
  await h.db.sql`
    INSERT INTO files (id, owner_user_id, purpose, storage_key, mime, size_bytes, width, height,
                       scan_status, moderation_status, exif_stripped, upload_completed_at,
                       source_kind, rights, variants, variants_meta)
    VALUES (${fileId}, ${LIBRARY_HOLDER_USER_ID}, 'library_asset', ${variants.original}, 'image/jpeg',
            1000, 2400, 1600, 'clean', 'approved', true, now(), 'tatva_owned',
            ${JSON.stringify({ licence_id: 'tatva-assignment', licence_record_id: licence!.id })}::jsonb,
            ${JSON.stringify(variants)}::jsonb, ${JSON.stringify(meta)}::jsonb)`;
  const [category] = await h.db.sql<{ id: string }[]>`SELECT id FROM studio_categories LIMIT 1`;
  const [design] = await h.db.sql<{ id: string }[]>`
    INSERT INTO studio_designs (source_kind, file_id, category_id, title, attribution, status, published_at)
    VALUES ('licensed', ${fileId}, ${category!.id}, ${title},
            ${JSON.stringify({ creator: 'Tatva Environment', licence_id: licence!.id, source_ref: null, consent_ref: null, label: 'tatva_editorial' })}::jsonb,
            'published', now()) RETURNING id`;
  await h.db.sql`
    INSERT INTO library_assets (status, source_id, licence_id, file_id, title, room_type, category_id,
                                content_kind, checklist, studio_design_id, published_at)
    VALUES ('published', ${source!.id}, ${licence!.id}, ${fileId}, ${title}, ${room}::room_type,
            ${category!.id}, 'editorial', '{}'::jsonb, ${design!.id}, now())`;
  return design!.id;
}
