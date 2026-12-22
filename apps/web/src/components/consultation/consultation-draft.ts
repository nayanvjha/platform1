import {
  CONSULTATION_MESSAGE_MAX,
  CONSULTATION_WINDOWS_MAX,
  ConsultationMode,
  ConsultationTimeline,
  ConsultationWindow,
  ProBudgetBand,
  RoomType,
} from '@tatva/contracts';
import { todayInIndia } from './consultation-copy';

/** HZ-09 FR-8: the unsent answers, in this tab's own storage only. Gone when sent or the tab closes. */
export interface FormDraft {
  room: RoomType | '';
  area: string;
  band: ProBudgetBand | '';
  timeline: ConsultationTimeline | '';
  /** Where the work is: a listed area's id, or empty. */
  locality: string;
  pincode: string;
  mode: ConsultationMode;
  windows: ConsultationWindow[];
  message: string;
}

export function writeDraft(key: string, d: FormDraft | null): void {
  try {
    if (d) sessionStorage.setItem(key, JSON.stringify(d));
    else sessionStorage.removeItem(key);
  } catch {
    // Storage is off: the form still works, it is only not kept.
  }
}

/** Known answers only, and no day that has gone by. */
export function parseDraft(text: string | null): FormDraft | null {
  if (!text) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const today = todayInIndia();
  return {
    room: RoomType.safeParse(d.room).data ?? '',
    area: str(d.area),
    band: ProBudgetBand.safeParse(d.band).data ?? '',
    timeline: ConsultationTimeline.safeParse(d.timeline).data ?? '',
    locality: str(d.locality),
    pincode: str(d.pincode),
    mode: ConsultationMode.safeParse(d.mode).data ?? 'message_first',
    windows: (Array.isArray(d.windows) ? d.windows : [])
      .flatMap((w) => ConsultationWindow.safeParse(w).data ?? [])
      .filter((w) => w.date >= today)
      .slice(0, CONSULTATION_WINDOWS_MAX),
    message: str(d.message).slice(0, CONSULTATION_MESSAGE_MAX),
  };
}

export function readDraft(key: string): FormDraft | null {
  try {
    return parseDraft(sessionStorage.getItem(key));
  } catch {
    return null;
  }
}
