import {
  ApplySiteCorrections,
  PutSiteMeasurements,
  SiteCorrectionPreview,
  SiteCorrectionsApplied,
  SiteVisitDetail,
  SiteVisitList,
  SiteVisitSubmitted,
  type SiteMeasurement,
  type SiteVisitSummary,
  type SiteVisitWall,
  type SiteWallDifference,
} from '@tatva/contracts';
import { MM_PER_FOOT, MM_PER_INCH, parseLength, SITE_BASIS_WORDS } from '@tatva/design';
import { File, Paths } from 'expo-file-system';
import { z } from 'zod';
import { api } from './api';

/**
 * BF-141 running DS-055 items 3 and 4: the professional's site visit on the phone. Measurements are
 * kept as a draft on the phone until sent, so weak site signal never loses work. Checked by the
 * founder's walk scripts only (`records/BF-141/walk-site-visit.md`); never a laptop simulator.
 * The server decides everything that matters: who may visit, the tolerance and what becomes "site
 * verified". Nothing here is AI.
 */

export interface DraftWall {
  element_id: string;
  measured_mm: number | null;
  note: string;
  /** Photo file ids already sent, and photos still waiting to upload (local uris). */
  photo_file_ids: string[];
  pending: string[];
  /** PS-03: the room chip picked (inside face); absent on an open wall and in older drafts. */
  room_id?: string | null;
  /** What stands in the length field and is not kept yet, put back when the visit opens again. */
  typing?: { text: string; feet: boolean };
  /** The size of each photo still waiting, so a later upload can make it smaller. */
  sizes?: Record<string, { width: number; height: number }>;
}

export type VisitDraft = Record<string, DraftWall>;

/** A length typed in mm, or in feet and inches ("10' 6\"", "10 ft 6 in"). Null when unreadable. */
export function readLength(text: string, feet: boolean): number | null {
  const t = text.trim();
  if (!t) return null;
  if (!feet) {
    const n = Number(t.replace(/,/g, ''));
    return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
  }
  const m = /^(\d+(?:\.\d+)?)\s*(?:'|ft|feet)?\s*(?:(\d+(?:\.\d+)?)\s*(?:"|in|inches)?)?$/i.exec(t);
  if (m) {
    const mm = Number(m[1]) * MM_PER_FOOT + (m[2] ? Number(m[2]) * MM_PER_INCH : 0);
    return mm > 0 ? Math.round(mm) : null;
  }
  const parsed = parseLength(t);
  return parsed && parsed > 0 ? Math.round(parsed) : null;
}

/** "3 of 14 walls measured" (honest progress, DS-055 section 7). */
export function progressWords(draft: VisitDraft, walls: number): string {
  const done = Object.values(draft).filter((w) => w.measured_mm !== null).length;
  return `${done} of ${walls} wall${walls === 1 ? '' : 's'} measured`;
}

/** The difference shown after entry, and whether it is outside the tolerance. */
export function differenceOf(drawnMm: number, measuredMm: number, toleranceMm: number) {
  const diff = Math.round(measuredMm - drawnMm);
  return { diff, outside: Math.abs(diff) > toleranceMm };
}

/**
 * PS-03 (FR-8): the room an inside-face reading is taken from: the chip picked, else the first
 * (alphabetical) room. Null on an open wall (FR-3: centre to centre or skip) or from a server that
 * sends no rooms.
 */
export function roomFor(wall: SiteVisitWall, picked: string | null | undefined) {
  const options = wall.room_options ?? [];
  if (wall.open_wall || options.length === 0) return null;
  return options.find((o) => o.room_id === picked) ?? options[0]!;
}

/**
 * PS-03 (FR-2): a kept reading of a wall in a room that names no room was taken centre to centre by
 * an older app. It is compared centre to centre and says so, until the wall is measured again.
 */
export const olderReading = (wall: SiteVisitWall, entry: DraftWall): boolean =>
  roomFor(wall, null) !== null && entry.measured_mm !== null && !entry.room_id;

const BASIS_WORDS = { inside: 'inside to inside', centre: 'centre to centre' } as const;

/** PS-03 (FR-8): "4 mm shorter than the plan, inside to inside", in words, not colour. */
export function differenceWords(
  drawnMm: number,
  measuredMm: number,
  toleranceMm: number,
  inside: boolean,
  /** FR-2: read by an older app, which knew only centre to centre. */
  older = false,
): string {
  const { diff, outside } = differenceOf(drawnMm, measuredMm, toleranceMm);
  const basis = older
    ? SITE_BASIS_WORDS.centre_line_legacy
    : BASIS_WORDS[inside ? 'inside' : 'centre'];
  const size =
    diff === 0
      ? 'Matches the plan'
      : `${Math.abs(diff).toLocaleString('en-IN')} mm ${diff > 0 ? 'longer' : 'shorter'} than the plan`;
  return `${size}, ${basis}${outside ? ', outside the tolerance' : ''}`;
}

/**
 * The set the server is sent: measured walls only, with their sent photos. PS-03 (FR-9): `basis`
 * and `room_id` only when the visit detail says the server reads them (`basisSupported`); an older
 * server refuses unknown keys.
 */
export function toMeasurements(draft: VisitDraft, basisSupported = false): SiteMeasurement[] {
  return Object.values(draft)
    .filter((w) => w.measured_mm !== null)
    .map((w) => ({
      element_id: w.element_id,
      measured_mm: w.measured_mm!,
      ...(w.note.trim() ? { note: w.note.trim() } : {}),
      photo_file_ids: w.photo_file_ids,
      ...(basisSupported
        ? w.room_id
          ? { basis: 'inside_face' as const, room_id: w.room_id }
          : { basis: 'centre_line_legacy' as const }
        : {}),
    }));
}

/**
 * Why "Send" is not ready yet, or null. Nothing is submitted until every photo is sent; offline
 * (`waiting`), a photo on the phone counts, because it goes up first when the connection returns.
 */
export function sendBlocker(draft: VisitDraft, minPhotos: number, waiting = false): string | null {
  const measured = Object.values(draft).filter((w) => w.measured_mm !== null);
  if (!measured.length) return 'Measure at least one wall first.';
  if (!waiting && measured.some((w) => w.pending.length))
    return 'Some photos are still waiting to upload.';
  const photos = (w: DraftWall) => w.photo_file_ids.length + (waiting ? w.pending.length : 0);
  if (measured.some((w) => photos(w) < minPhotos))
    return `Each measured wall needs at least ${minPhotos} photo${minPhotos === 1 ? '' : 's'}.`;
  return null;
}

const DraftSchema = z.record(
  z.string(),
  z.object({
    element_id: z.string(),
    measured_mm: z.number().nullable(),
    note: z.string(),
    photo_file_ids: z.array(z.string()),
    pending: z.array(z.string()),
    room_id: z.string().nullable().optional(),
    typing: z.object({ text: z.string(), feet: z.boolean() }).optional(),
    sizes: z.record(z.string(), z.object({ width: z.number(), height: z.number() })).optional(),
  }),
);

/** A kept draft, or nothing when it does not read (older drafts have no room and still read). */
export function parseDraft(text: string): VisitDraft {
  try {
    const parsed = DraftSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

// Removed on sign-out (`dropKeptWork`). The server refuses a visit to anyone but its professional.
const draftFile = (visitId: string, end = '') =>
  new File(
    Paths.document,
    `site-visit-${visitId.replace(/[^a-z0-9-]/gi, '_').slice(0, 60)}${end}.json`,
  );
/** There while Send was pressed without a connection and has not gone yet. */
const queueFile = (visitId: string) => draftFile(visitId, '-send');

export const visitDrafts = {
  async read(visitId: string): Promise<VisitDraft> {
    try {
      const f = draftFile(visitId);
      if (!f.exists) return {};
      return parseDraft(await f.text());
    } catch {
      return {};
    }
  },
  write(visitId: string, draft: VisitDraft): void {
    try {
      const f = draftFile(visitId);
      if (!f.exists) f.create();
      f.write(JSON.stringify(draft));
    } catch {
      // A lost draft is an inconvenience; the sent measurements are on the server.
    }
  },
  /** PS-03 walk 4: Send was pressed offline, and is still waiting for a connection. */
  queued(visitId: string): boolean {
    try {
      return queueFile(visitId).exists;
    } catch {
      return false;
    }
  },
  queue(visitId: string, on: boolean): void {
    try {
      const f = queueFile(visitId);
      if (on && !f.exists) f.create();
      if (!on && f.exists) f.delete();
    } catch {
      // The measurements are kept either way; the person can press Send again.
    }
  },
  clear(visitId: string): void {
    try {
      for (const f of [draftFile(visitId), queueFile(visitId)]) if (f.exists) f.delete();
    } catch {
      // Nothing to clear.
    }
  },
};

export const siteVisitApi = {
  detail: (visitId: string) =>
    api.request(`/site-visits/${encodeURIComponent(visitId)}`, { schema: SiteVisitDetail }),
  save: (visitId: string, draft: VisitDraft, basisSupported = false) =>
    api.request(`/site-visits/${encodeURIComponent(visitId)}/measurements`, {
      method: 'PUT',
      body: PutSiteMeasurements.parse({ measurements: toMeasurements(draft, basisSupported) }),
      schema: SiteVisitDetail,
    }),
  submit: (visitId: string) =>
    api.request(`/site-visits/${encodeURIComponent(visitId)}/submit`, {
      method: 'POST',
      body: { confirm: true },
      schema: SiteVisitSubmitted,
    }),
};

/**
 * PS-03: the newest submitted visit with a wall outside the tolerance (the one whose corrections the
 * owner is offered), or null.
 */
export function visitWithCorrections(items: readonly SiteVisitSummary[]): SiteVisitSummary | null {
  return (
    [...items]
      .filter((v) => v.status === 'submitted' && v.differences.some((d) => !d.within_tolerance))
      .sort((a, b) => (b.submitted_at ?? '').localeCompare(a.submitted_at ?? ''))[0] ?? null
  );
}

/** The newest submitted visit, or null: with nothing to correct, the owner is told so. */
export const newestSubmitted = (items: readonly SiteVisitSummary[]): SiteVisitSummary | null =>
  items
    .filter((v) => v.status === 'submitted')
    .sort((a, b) => (b.submitted_at ?? '').localeCompare(a.submitted_at ?? ''))[0] ?? null;

/**
 * PS-03 (FR-2): readings an older app took centre to centre that differ from the plan. No correction
 * is worked out from one, so the owner is shown it as it was read.
 */
export const olderDifferences = (visit: SiteVisitSummary): SiteWallDifference[] =>
  visit.differences.filter((d) => d.basis === 'centre_line_legacy' && !d.within_tolerance);

/** PS-03 (FR-6): the plan owner's side: visits of a plan, their corrections, and applying them. */
export const siteCorrectionsApi = {
  visits: (planId: string) =>
    api.request(`/plans/${encodeURIComponent(planId)}/site-visits`, { schema: SiteVisitList }),
  preview: (visitId: string) =>
    api.request(`/site-visits/${encodeURIComponent(visitId)}/corrections/preview`, {
      method: 'POST',
      body: {},
      schema: SiteCorrectionPreview,
    }),
  apply: (planId: string, visitId: string, proposalIds: string[]) =>
    api.request(`/plans/${encodeURIComponent(planId)}/site-corrections/apply`, {
      method: 'POST',
      body: ApplySiteCorrections.parse({
        visit_id: visitId,
        proposal_ids: proposalIds,
        confirm: true,
      }),
      schema: SiteCorrectionsApplied,
    }),
};
