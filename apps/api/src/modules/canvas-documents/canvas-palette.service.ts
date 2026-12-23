import { Inject, Injectable } from '@nestjs/common';
import {
  STYLE_SPECS,
  TATVA_PALETTES,
  type MoodboardPalette,
  type MoodboardPalettes,
  type MoodboardPalettesQuery,
} from '@tatva/contracts';
import { familyName, hexToLab } from '@tatva/core';
import type { DbHandle } from '@tatva/db';
import type { Storage } from '@tatva/storage';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { DB, STORAGE } from '../../infra/infra.module';
import { colourFamilies } from '../boards/views';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { CanvasDocumentsService } from './canvas-documents.service';
import { measuredPalette, mergeColours, type MeasuredColour } from './palette';

/** The thumbnail read for measuring is never larger than this. */
const MAX_BYTES = 4 * 1024 * 1024;
const json = <T>(v: unknown): T => (typeof v === 'string' ? (JSON.parse(v) as T) : (v as T));

/**
 * MB-05 (`mvx_moodboard_palette`): up to five colours of one picture on a moodboard. The picture's
 * stored measured colours (`file_features.dominant_colours`) when it has them, else a 64 px copy of
 * its thumbnail read now. Only an editor of the moodboard asks, and only for a picture the moodboard
 * may show (the file route's rights check runs first). Never Tatva AI; nothing is written.
 */
@Injectable()
export class CanvasPaletteService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    @Inject(STORAGE) private readonly storage: Storage,
    private readonly docs: CanvasDocumentsService,
    private readonly features: FeatureFlagsService,
  ) {}

  async extract(actor: UserActor, docId: string, elementId: string): Promise<MoodboardPalette> {
    await this.docs.assertOn();
    await this.features.assertOn('mvx_moodboard_palette', () => new ApiError('FEATURE_OFF'));
    await this.docs.access(this.handle.db, actor.userId, docId, 'edit');
    const [el] = (await this.handle.db.execute(sql`
      SELECT type, file_id FROM canvas_elements
       WHERE id = ${elementId} AND document_id = ${docId} AND deleted_at IS NULL`)) as unknown as {
      type: string;
      file_id: string | null;
    }[];
    if (!el || !el.file_id || (el.type !== 'image' && el.type !== 'product'))
      throw new ApiError('NOT_FOUND');
    // The same rights check as showing the picture: a licence that ended answers 404 here too.
    await this.docs.signedFile(docId, el.file_id, 'thumb');
    const [f] = (await this.handle.db.execute(sql`
      SELECT f.variants, ff.dominant_colours
        FROM files f LEFT JOIN file_features ff ON ff.file_id = f.id
       WHERE f.id = ${el.file_id}`)) as unknown as {
      variants: unknown;
      dominant_colours: unknown;
    }[];
    const stored = (json<{ hex?: string; weight?: number }[] | null>(f?.dominant_colours) ?? [])
      .filter((c): c is MeasuredColour => typeof c.hex === 'string' && typeof c.weight === 'number')
      .map((c) => ({ hex: c.hex.toLowerCase(), weight: c.weight }));
    let colours = stored.length ? mergeColours(stored) : null;
    const from: MoodboardPalette['from'] = colours ? 'stored' : 'measured';
    if (!colours) {
      const key = json<Record<string, string> | null>(f?.variants)?.thumb;
      if (!key) throw new ApiError('VALIDATION_FAILED', { reason: 'unreadable' });
      colours = await measuredPalette(await this.storage.read(key, MAX_BYTES));
      if (!colours?.length) throw new ApiError('VALIDATION_FAILED', { reason: 'unreadable' });
    }
    const families = await colourFamilies(this.handle.db);
    return {
      colours: colours.map((c) => ({
        hex: c.hex,
        weight: c.weight,
        family: familyName(hexToLab(c.hex), families),
      })),
      from,
    };
  }

  /** The ready palettes: Tatva's colour stories, then each style's own colours, with family names. */
  async ready(style?: MoodboardPalettesQuery['style']): Promise<MoodboardPalettes> {
    await this.docs.assertOn();
    await this.features.assertOn('mvx_moodboard_palette', () => new ApiError('FEATURE_OFF'));
    const families = await colourFamilies(this.handle.db);
    const colours = (hexes: readonly string[]) =>
      hexes.map((hex) => ({ hex, family: familyName(hexToLab(hex), families) }));
    return {
      palettes: [
        ...(style ? [] : TATVA_PALETTES).map((p) => ({
          id: p.id,
          name: p.name,
          kind: 'tatva' as const,
          colours: colours(p.hexes),
        })),
        ...STYLE_SPECS.filter((s) => !style || s.slug === style).map((s) => ({
          id: s.slug,
          name: s.display_name,
          kind: 'style' as const,
          colours: colours(s.palette),
        })),
      ],
    };
  }
}
