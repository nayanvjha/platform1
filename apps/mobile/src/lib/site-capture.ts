import {
  AddCaptureMeasurement,
  AddCapturePhoto,
  PutCaptureNote,
  SiteCaptureList,
  SiteCaptureRoom,
  type CaptureKind,
  type CaptureMethod,
  type CapturePhoto,
  type MeasurementState,
} from '@tatva/contracts';
import { api } from './api';
import { API_BASE_URL } from './config';

/**
 * Design parity P2.10 (screens 106 to 111): site capture over a home plan's own rooms. Every call
 * is a real route (`/plans/{id}/site-capture...`), checked by the shared contract. The whole area
 * sits behind the registry flag `plan_site_visit` (`features.plan_site_visit`, seed 050), the same
 * legal gate as the professional's site visit, off until counsel reads the wording: the entry is
 * hidden and the route shows nothing while it is off, and the server answers 404.
 *
 * Distinct from the room photo upload (`/rooms/photo-sets`, Tatva AI photo reading): these photos
 * are `site_photo` files and never set a size.
 */

const enc = encodeURIComponent;
const base = (planId: string) => `/plans/${enc(planId)}/site-capture`;
const room = (planId: string, roomId: string) => `${base(planId)}/rooms/${enc(roomId)}`;

export const siteCaptureApi = {
  /** 106 and 111: the plan's rooms with their photos and sizes. */
  list: (planId: string) => api.request(base(planId), { schema: SiteCaptureList }),
  /** 108: one room. */
  room: (planId: string, roomId: string) =>
    api.request(room(planId, roomId), { schema: SiteCaptureRoom }),
  /** 109: one reading (length, width and height replace the earlier one). */
  addMeasurement: (planId: string, roomId: string, body: AddCaptureMeasurement) =>
    api.request(`${room(planId, roomId)}/measurements`, {
      method: 'POST',
      body: AddCaptureMeasurement.parse(body),
      schema: SiteCaptureRoom,
    }),
  /** 108 and 110: an uploaded `site_photo` file joins the room. */
  addPhoto: (planId: string, roomId: string, fileId: string) =>
    api.request(`${room(planId, roomId)}/photos`, {
      method: 'POST',
      body: AddCapturePhoto.parse({ file_id: fileId }),
      schema: SiteCaptureRoom,
    }),
  /** 108: the room note, set or cleared. */
  putNote: (planId: string, roomId: string, note: string) =>
    api.request(`${room(planId, roomId)}/note`, {
      method: 'PUT',
      body: PutCaptureNote.parse({ note: note.trim() || null }),
      schema: SiteCaptureRoom,
    }),
};

/** A photo the phone can load: the API path first (LIVE-03), the storage link otherwise. */
export function photoUri(p: CapturePhoto | null | undefined): string | null {
  if (!p) return null;
  return p.path ? `${API_BASE_URL}${p.path}` : p.url;
}

/** "4 200 mm": thousands grouped with a space, as the reference shows them. */
export function mm(value: number): string {
  return `${String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} mm`;
}

/** "4 200 by 3 600 mm", or null without both sides. */
export function sizeWords(length: number | null, width: number | null): string | null {
  if (length === null || width === null) return null;
  return `${mm(length).replace(' mm', '')} by ${mm(width)}`;
}

/** A whole number of millimetres from what was typed ("3 200", "3,200 mm"), or null. */
export function readMm(text: string): number | null {
  const clean = text.replace(/mm$/i, '').replace(/[\s,]/g, '');
  if (!/^\d+$/.test(clean)) return null;
  const n = Number(clean);
  return n >= 1 && n <= 100_000 ? n : null;
}

/**
 * The state the server will store (D-TB-03, the same rule as `stateForSource`): a tape or laser
 * reading taken in the room is site verified; anything else is estimated. For "This will show as".
 */
export function previewState(method: CaptureMethod, onSite: boolean): MeasurementState {
  return (method === 'tape' || method === 'laser') && onSite ? 'site_verified' : 'estimated';
}

export const SINGLE_KINDS: readonly CaptureKind[] = ['length', 'width', 'height'];

/** What the measurement sheet sends, or the reason it cannot yet. */
export function measurementBody(input: {
  kind: CaptureKind;
  label: string;
  value: string;
  method: CaptureMethod;
  onSite: boolean;
  note: string;
}): { ok: true; body: AddCaptureMeasurement } | { ok: false; reason: 'value' | 'label' } {
  const value = readMm(input.value);
  if (value === null) return { ok: false, reason: 'value' };
  const single = SINGLE_KINDS.includes(input.kind);
  const label = input.label.trim();
  if (!single && !label) return { ok: false, reason: 'label' };
  const note = input.note.trim();
  return {
    ok: true,
    body: {
      kind: input.kind,
      ...(single ? {} : { label: label.slice(0, 60) }),
      value_mm: value,
      method: input.method,
      on_site_confirmed: input.onSite,
      ...(note ? { note: note.slice(0, 500) } : {}),
    },
  };
}
