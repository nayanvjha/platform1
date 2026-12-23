import { ROOM_LABEL, scene } from '@tatva/core';
import { styleSpec, type CanvasFrameBrief, type CanvasStartBrief } from '@tatva/contracts';
import { sql } from 'drizzle-orm';
import type { Tx } from '../../common/database/transaction';

type NewElement = Omit<scene.SceneElement, 'version'>;

/** Label and swatch sizes on a new infinite moodboard, in canvas units (one PDF point). */
const LABEL = { w: 640, h: 56 };
const SWATCH = { y: 72, w: 96, gap: 12 };
/** On a page: the space around the edge. */
const MARGIN = 36;

/** What a page keeps of a brief: the answers, not the shape it already is. */
export function keptBrief({ page_size: _p, ...brief }: CanvasStartBrief): CanvasFrameBrief | null {
  return Object.keys(brief).length ? brief : null;
}

/** "Living room, Japandi", "Japandi", "Living room", or null for an empty brief. */
export function briefLabel(brief: CanvasStartBrief): string | null {
  const room = brief.room ? ROOM_LABEL[brief.room] : null;
  const style = brief.style ? (styleSpec(brief.style)?.display_name ?? null) : null;
  return [room, style].filter(Boolean).join(', ') || null;
}

/** The brief's colours: the chosen ones, else the style's swatch colours, at most six. */
export function briefPalette(brief: CanvasStartBrief): string[] {
  const chosen = brief.palette ?? (brief.style ? (styleSpec(brief.style)?.swatch ?? []) : []);
  return [...new Set(chosen.map((h) => h.toLowerCase()))].slice(0, 6);
}

/**
 * MB-02: what a starting brief puts on a new moodboard: a removable text label at the top left and
 * a row of swatches under it. Plain elements, nothing locked, so the member may move or delete them.
 */
export function briefElements(brief: CanvasStartBrief, newId: () => string): NewElement[] {
  const out: NewElement[] = [];
  const label = briefLabel(brief);
  const style = brief.style ? styleSpec(brief.style) : null;
  const colours = briefPalette(brief);
  let on = { parent: null as string | null, x: 0, y: 0, w: LABEL.w, side: SWATCH.w };
  if (brief.page_size) {
    const page = scene.pageFor(brief.page_size);
    const box = scene.artboardBox(page);
    const kept = keptBrief(brief);
    const parent = newId();
    out.push({
      id: parent,
      type: 'frame',
      parent_id: null,
      z: 1,
      x: 0,
      y: 0,
      ...box,
      rotation: 0,
      props: {
        name: 'Page',
        clip: true,
        fill: 'white',
        artboard: page,
        ...(kept ? { brief: kept } : {}),
      },
      locked: false,
    });
    const w = box.w - MARGIN * 2;
    const n = Math.max(1, colours.length);
    const side = Math.min(SWATCH.w, (w - SWATCH.gap * (n - 1)) / n);
    on = { parent, x: MARGIN, y: MARGIN, w, side };
  }
  if (label)
    out.push({
      id: newId(),
      type: 'text',
      parent_id: on.parent,
      z: 1,
      x: on.x,
      y: on.y,
      w: on.w,
      h: LABEL.h,
      rotation: 0,
      props: { text: label, font: 'display', size: 'l', colour: 'ink', align: 'left' },
      locked: false,
    });
  colours.forEach((hex, i) =>
    out.push({
      id: newId(),
      type: 'swatch',
      parent_id: on.parent,
      z: 2 + i,
      x: on.x + i * (on.side + SWATCH.gap),
      y: on.y + (label ? SWATCH.y : 0),
      w: on.side,
      h: on.side,
      rotation: 0,
      props: { hex, name: style ? `${style.display_name} ${i + 1}` : hex },
      locked: false,
    }),
  );
  return out;
}

/** Writes new elements into a document in one statement (MB-01 conversion, MB-02 brief). */
export async function insertSceneElements(
  tx: Tx,
  documentId: string,
  elements: readonly NewElement[],
  createdBy: string,
): Promise<void> {
  if (!elements.length) return;
  const rows = elements.map((e) => ({
    ...e,
    hidden: e.hidden ?? false,
    file_id: typeof e.props.file_id === 'string' ? e.props.file_id : null,
  }));
  await tx.execute(sql`
    INSERT INTO canvas_elements (id, document_id, parent_id, type, z, x, y, w, h, rotation, props, file_id, locked,
                                 hidden, created_by)
    SELECT x.id, ${documentId}, x.parent_id, x.type, x.z, x.x, x.y, x.w, x.h, x.rotation, x.props, x.file_id,
           x.locked, x.hidden, ${createdBy}
      FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS x(
           id uuid, parent_id uuid, type text, z numeric, x float8, y float8, w float8, h float8, rotation real,
           props jsonb, file_id uuid, locked boolean, hidden boolean)`);
}
