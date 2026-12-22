import { Inject, Injectable } from '@nestjs/common';
import type { MoodboardNoteLine, MoodboardNotesSummary } from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { CanvasDocumentsService } from './canvas-documents.service';

const json = <T>(v: unknown): T => (typeof v === 'string' ? (JSON.parse(v) as T) : (v as T));
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}...` : s);
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

interface NoteRow {
  id: string;
  type: string;
  x: number;
  y: number;
  props: unknown;
}
interface ThreadRow {
  thread_id: string;
  element_id: string | null;
  x: number;
  y: number;
  body: string | null;
  el_x: number | null;
  el_y: number | null;
  el_props: unknown;
  el_type: string | null;
}

/**
 * MB-07 (`mvx_moodboard_notes`): "Notes for the professional". Sticky notes and open comment threads
 * of one moodboard as lines in reading order. Code only; a reader of the moodboard may ask; nothing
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
    await this.docs.access(this.handle.db, actor.userId, docId, 'view');
    const notes = (await this.handle.db.execute(sql`
      SELECT id, type, x, y, props FROM canvas_elements
       WHERE document_id = ${docId} AND type = 'sticky' AND deleted_at IS NULL AND NOT hidden`)) as unknown as NoteRow[];
    const threads = (await this.handle.db.execute(sql`
      SELECT t.id AS thread_id, t.element_id, t.x, t.y,
             (SELECT c.body FROM canvas_comments c
               WHERE c.thread_id = t.id AND c.deleted_at IS NULL AND c.body IS NOT NULL
               ORDER BY c.created_at LIMIT 1) AS body,
             e.x AS el_x, e.y AS el_y, e.props AS el_props, e.type AS el_type
        FROM canvas_threads t
        LEFT JOIN canvas_elements e ON e.id = t.element_id AND e.deleted_at IS NULL
       WHERE t.document_id = ${docId} AND t.resolved_at IS NULL
         AND (t.anchor_kind = 'point' OR e.id IS NOT NULL)`)) as unknown as ThreadRow[];
    const named = (props: unknown, type: string | null): string => {
      const p = json<Record<string, unknown>>(props) ?? {};
      const n =
        typeof p.name === 'string' && p.name.trim()
          ? p.name
          : typeof p.title === 'string'
            ? p.title
            : '';
      return (
        oneLine(n) || (type === 'image' ? 'Picture' : type === 'product' ? 'Product' : 'Moodboard')
      );
    };
    const entries: (MoodboardNoteLine & { x: number; y: number })[] = [];
    for (const n of notes) {
      const p = json<Record<string, unknown>>(n.props) ?? {};
      const text = typeof p.text === 'string' ? oneLine(p.text) : '';
      if (!text) continue;
      entries.push({
        kind: 'note',
        element_id: n.id,
        thread_id: null,
        name: 'Note',
        text: clip(text, 300),
        line: `Note: ${clip(text, 300)}`,
        x: n.x,
        y: n.y,
      });
    }
    for (const t of threads) {
      const text = t.body ? oneLine(t.body) : '';
      if (!text) continue;
      const name = t.element_id ? named(t.el_props, t.el_type) : 'Moodboard';
      entries.push({
        kind: 'comment',
        element_id: t.element_id,
        thread_id: t.thread_id,
        name,
        text: clip(text, 300),
        line: `${name}: ${clip(text, 300)}`,
        x: t.el_x ?? t.x,
        y: t.el_y ?? t.y,
      });
    }
    entries.sort((a, b) => a.y - b.y || a.x - b.x);
    const lines = entries.slice(0, 200).map(({ x: _x, y: _y, ...line }) => line);
    return { lines };
  }
}
