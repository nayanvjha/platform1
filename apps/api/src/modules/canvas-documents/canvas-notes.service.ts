import { Inject, Injectable } from '@nestjs/common';
import type { MoodboardNoteLine, MoodboardNotesSummary } from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { commentReadable } from './canvas-collab.service';
import { CanvasDocumentsService } from './canvas-documents.service';

const json = <T>(v: unknown): T => (typeof v === 'string' ? (JSON.parse(v) as T) : (v as T));
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}...` : s);
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

interface ItemRow {
  id: string;
  parent_id: string | null;
  type: string;
  x: number;
  y: number;
  hidden: boolean;
  props: unknown;
}
interface ThreadRow {
  thread_id: string;
  element_id: string | null;
  x: number;
  y: number;
  body: string | null;
}

/**
 * MB-07 (`mvx_moodboard_notes`): "Notes for the professional". Sticky notes, notes
 * with a line to an item, and open comment threads of one moodboard as lines in reading order. Code only; a reader of the moodboard may ask; nothing
 * is written. A thread whose item was deleted is left out (it is shown as orphaned elsewhere).
 */
@Injectable()
export class CanvasNotesService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly docs: CanvasDocumentsService,
    private readonly features: FeatureFlagsService,
  ) {}

  async summary(actor: UserActor, docId: string): Promise<MoodboardNotesSummary> {
    await this.docs.assertOn();
    await this.features.assertOn('mvx_moodboard_notes', () => new ApiError('FEATURE_OFF'));
    await this.docs.access(this.handle.db, actor.userId, docId, 'view', false, true);
    const items = (await this.handle.db.execute(sql`
      SELECT id, parent_id, type, x, y, hidden, props FROM canvas_elements
       WHERE document_id = ${docId} AND deleted_at IS NULL`)) as unknown as ItemRow[];
    const byId = new Map(items.map((e) => [e.id, e]));
    /** Where an item stands on the moodboard: its own place is counted from the page or group it is on. */
    const at = (e: ItemRow, guard = 0): { x: number; y: number; hidden: boolean } => {
      const up = e.parent_id && guard < 50 ? byId.get(e.parent_id) : undefined;
      const from = up ? at(up, guard + 1) : { x: 0, y: 0, hidden: false };
      return {
        x: from.x + Number(e.x),
        y: from.y + Number(e.y),
        hidden: from.hidden || e.hidden,
      };
    };
    const threads = (await this.handle.db.execute(sql`
      SELECT t.id AS thread_id, t.element_id, t.x, t.y,
             (SELECT c.body FROM canvas_comments c
               WHERE c.thread_id = t.id AND c.deleted_at IS NULL AND c.body IS NOT NULL
                 AND ${commentReadable(actor.userId)}
               ORDER BY c.created_at LIMIT 1) AS body
        FROM canvas_threads t
       WHERE t.document_id = ${docId} AND t.resolved_at IS NULL`)) as unknown as ThreadRow[];
    const named = (props: unknown, type: string | null): string => {
      const p = json<Record<string, unknown>>(props) ?? {};
      const n =
        typeof p.name === 'string' && p.name.trim()
          ? p.name
          : typeof p.title === 'string'
            ? p.title
            : typeof (p.source as { title?: unknown } | undefined)?.title === 'string'
              ? (p.source as { title: string }).title
              : '';
      return (
        oneLine(n) || (type === 'image' ? 'Picture' : type === 'product' ? 'Product' : 'Moodboard')
      );
    };
    const entries: (MoodboardNoteLine & { x: number; y: number })[] = [];
    for (const n of items) {
      const group = n.type === 'text' && n.parent_id ? byId.get(n.parent_id) : undefined;
      const target = (json<Record<string, unknown>>(group?.props) ?? {}).callout_for;
      if (n.type !== 'sticky' && typeof target !== 'string') continue;
      const place = at(n);
      const p = json<Record<string, unknown>>(n.props) ?? {};
      const text = typeof p.text === 'string' ? clip(oneLine(p.text), 300) : '';
      if (!text || place.hidden) continue;
      // A note with a line to an item is about that item, and stands with it in the list.
      const about = typeof target === 'string' ? byId.get(target) : undefined;
      const name = about ? named(about.props, about.type) : 'Note';
      const { x, y } = about ? at(about) : place;
      entries.push({
        kind: 'note',
        element_id: about?.id ?? n.id,
        thread_id: null,
        name,
        text,
        line: `${name}: ${text}`,
        x,
        y,
      });
    }
    for (const t of threads) {
      const item = t.element_id ? byId.get(t.element_id) : undefined;
      if (t.element_id && (!item || at(item).hidden)) continue;
      const text = t.body ? clip(oneLine(t.body), 300) : '';
      if (!text) continue;
      const name = item ? named(item.props, item.type) : 'Moodboard';
      const { x, y } = item ? at(item) : t;
      entries.push({
        kind: 'comment',
        element_id: t.element_id,
        thread_id: t.thread_id,
        name,
        text,
        line: `${name}: ${text}`,
        x,
        y,
      });
    }
    entries.sort((a, b) => a.y - b.y || a.x - b.x);
    const lines = entries.slice(0, 200).map(({ x: _x, y: _y, ...line }) => line);
    return { lines };
  }
}
