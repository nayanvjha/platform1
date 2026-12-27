import {
  COA_NUMBER_RE,
  GSTIN_RE,
  MAX_SERVICE_AREAS,
  MAX_STYLE_TAGS,
  RegistrationState,
  type ProBudgetBand,
  type RegistrationStep,
  type TravelLimitKm,
  type WorkLanguage,
  WebRoleAddResult,
} from '@tatva/contracts';
import { z } from 'zod';
import { memberFetch, type MemberResult } from './member-api';

/**
 * HZ-01 (FR-9): the web side of professional registration v2. Same words, limits and rules as the
 * phone (`apps/mobile/src/lib/pro-registration.ts`), so the two surfaces agree. Everything the
 * professional enters is self-declared, and the draft is owner-only.
 */
export { MAX_SERVICE_AREAS, MAX_STYLE_TAGS };

export const PRO_REGISTER_PATH = '/professionals/register';

export const BUDGET_BANDS: { id: ProBudgetBand; label: string }[] = [
  { id: 'under_5l', label: 'Up to 5 lakh rupees' },
  { id: '5_to_15l', label: '5 to 15 lakh rupees' },
  { id: '15_to_40l', label: '15 to 40 lakh rupees' },
  { id: '40l_plus', label: 'Above 40 lakh rupees' },
];

export const LANGUAGES: { id: WorkLanguage; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'hi', label: 'Hindi' },
  { id: 'mr', label: 'Marathi' },
  { id: 'gu', label: 'Gujarati' },
  { id: 'ta', label: 'Tamil' },
  { id: 'te', label: 'Telugu' },
  { id: 'kn', label: 'Kannada' },
  { id: 'ml', label: 'Malayalam' },
  { id: 'bn', label: 'Bengali' },
  { id: 'pa', label: 'Punjabi' },
];

export const TRAVEL_LIMITS: TravelLimitKm[] = [5, 10, 25, 50];

/** The web steps, in order. The server's finer steps (budget, languages) share one screen. */
export const WEB_STEPS = [
  { n: 1, id: 'trade', label: 'Your trade' },
  { n: 2, id: 'areas', label: 'Where you work' },
  { n: 3, id: 'reach', label: 'How far you go' },
  { n: 4, id: 'work', label: 'Your work' },
  { n: 5, id: 'styles', label: 'Your styles' },
  { n: 6, id: 'rule', label: 'How listing works' },
] as const;
export type WebStepId = (typeof WEB_STEPS)[number]['id'];

/** Where the draft stands on the web: the furthest step a person can open. */
export function furthestStep(next: RegistrationStep | null): number {
  switch (next) {
    case 'trade':
      return 1;
    case 'areas':
      return 2;
    case 'budget':
    case 'languages':
      return 4;
    case 'styles':
      return 5;
    default:
      return 6;
  }
}

/** The step to show: the one asked for in the address, kept within what the draft allows. */
export function stepToShow(
  asked: string | null | undefined,
  next: RegistrationStep | null,
): number {
  const furthest = furthestStep(next);
  const n = Number(asked);
  if (!Number.isInteger(n) || n < 1) return furthest;
  return Math.min(n, furthest);
}

/**
 * Where a person who comes back without a step in the address starts. Reach is optional, so the
 * server's next step goes past it; one with nothing chosen there has not been through it yet.
 */
export function resumeStep(state: RegistrationState): number {
  const reached = state.travel_limit_km !== null || state.remote_ok || state.pincodes.length > 0;
  return state.next_step === 'budget' && !reached ? 3 : furthestStep(state.next_step);
}

/** What the trade step also asks, as the server holds it. */
export const ProDetails = z.object({
  business_name: z.string().nullable(),
  gstin: z.string().nullable(),
  coa_registration_no: z.string().nullable(),
});
export type ProDetails = z.infer<typeof ProDetails>;

/** A verified professional's changes that wait for a Tatva check; the earlier details stay public. */
export async function readWaitingChanges(fetcher?: typeof fetch): Promise<string[]> {
  const r = await memberFetch(
    '/professionals/me',
    z.object({ pending_changes: z.record(z.string(), z.unknown()) }),
    {},
    fetcher,
  );
  return r.ok ? Object.keys(r.data.pending_changes) : [];
}

/** The same words as the phone's preview. */
export const waitingText = (fields: string[]) =>
  fields.includes('business_name')
    ? 'Your new business name shows after we review it. The earlier name stays public until then.'
    : 'Your change shows after we review it. The earlier details stay public until then.';

/** The saved business name and numbers, or null when they could not be read. */
export async function readProDetails(fetcher?: typeof fetch): Promise<ProDetails | null> {
  const r = await memberFetch('/professionals/me', ProDetails, {}, fetcher);
  return r.ok ? r.data : null;
}

export const TRADE_COPY = {
  business: 'Business or studio name',
  business_optional: 'Business or studio name (optional)',
  business_missing: 'Add the name of your firm or studio.',
  business_short: 'Use at least 2 letters.',
  gstin: 'GSTIN (optional)',
  gstin_help: 'Never shown on your profile.',
  gstin_wrong:
    "This GSTIN doesn't look right. A GSTIN has 15 characters. Check it or leave the field empty.",
  coa: 'Council of Architecture registration number',
  coa_help:
    "The title 'Architect' appears on your profile only after we check this number with the Council of Architecture. This is required by the Architects Act, 1972.",
  coa_missing: 'Enter your Council of Architecture registration number to continue.',
  coa_wrong: 'A registration number looks like CA/2019/12345. Check it on your certificate.',
} as const;

export type DetailErrors = Partial<Record<keyof ProDetails, string>>;

/** FR-7: a firm needs its name; a GSTIN is checked for its shape only; an architect needs a number. */
export function detailErrors(d: {
  firm: boolean;
  business: string;
  gstin: string;
  coa: string;
  needsCoa: boolean;
}): DetailErrors {
  const out: DetailErrors = {};
  const business = d.business.trim();
  if (d.firm && !business) out.business_name = TRADE_COPY.business_missing;
  else if (business.length === 1) out.business_name = TRADE_COPY.business_short;
  if (d.gstin.trim() && !GSTIN_RE.test(d.gstin.trim().toUpperCase()))
    out.gstin = TRADE_COPY.gstin_wrong;
  if (d.needsCoa) {
    if (!d.coa.trim()) out.coa_registration_no = TRADE_COPY.coa_missing;
    else if (!COA_NUMBER_RE.test(d.coa.trim().toUpperCase()))
      out.coa_registration_no = TRADE_COPY.coa_wrong;
  }
  return out;
}

/** The fields a save changes. A number that no chosen trade needs is left as it is. */
export function changedDetails(next: ProDetails, saved: ProDetails | null): Partial<ProDetails> {
  const out: Partial<ProDetails> = {};
  for (const key of ['business_name', 'gstin', 'coa_registration_no'] as const)
    if (next[key] !== (saved?.[key] ?? null)) out[key] = next[key];
  return out;
}

/** Pincode input: digits only, six long, not starting with 0 (India Post). */
export function pincodeProblem(
  raw: string,
  existing: string[],
  localityCount: number,
): string | null {
  const p = raw.trim();
  if (!/^\d{6}$/.test(p)) return 'Enter a six-digit pincode.';
  if (p.startsWith('0')) return 'An Indian pincode does not start with 0.';
  if (existing.includes(p)) return 'You have already added this pincode.';
  if (existing.length + localityCount >= MAX_SERVICE_AREAS)
    return `You can add up to ${MAX_SERVICE_AREAS} areas in all.`;
  return null;
}

/** Toggles an id in a list, keeping the order of first choice. */
export function toggled<T>(list: T[], id: T, max?: number): T[] {
  if (list.includes(id)) return list.filter((x) => x !== id);
  if (max !== undefined && list.length >= max) return list;
  return [...list, id];
}

export type RegistrationRead =
  | { kind: 'ready'; state: RegistrationState }
  /** Signed in, but no professional record yet: the first step creates it. */
  | { kind: 'not_started' }
  | { kind: 'signed_out' }
  /** Signed in without the professional side on this account: it can be added here. */
  | { kind: 'needs_role' }
  /** The switch is off on the server, or this account may not register. */
  | { kind: 'off' }
  | { kind: 'failed' };

export async function readRegistration(fetcher?: typeof fetch): Promise<RegistrationRead> {
  const r = await memberFetch('/professionals/me/registration', RegistrationState, {}, fetcher);
  if (r.ok) return { kind: 'ready', state: r.data };
  if (r.status === 401) return { kind: 'signed_out' };
  if (r.status === 404)
    return r.details.reason === 'not_started' ? { kind: 'not_started' } : { kind: 'off' };
  if (r.status === 403)
    return r.code === 'ROLE_REQUIRED' ? { kind: 'needs_role' } : { kind: 'off' };
  return { kind: 'failed' };
}

/** What adding the professional side came to. */
export type RoleAddOutcome = 'added' | 'name_required' | 'failed';

/**
 * Adds the professional side to the signed-in account (`PATCH /me/roles`; the new session arrives
 * as cookies). Already holding it counts as done. The server needs a name on the account first.
 */
export async function addProfessionalRole(fetcher?: typeof fetch): Promise<RoleAddOutcome> {
  const r = await memberFetch(
    '/me/roles',
    WebRoleAddResult,
    { method: 'PATCH', body: { add: 'professional' } },
    fetcher,
  );
  // Adding a second role leaves the first one active, and registration is for the active professional.
  if (r.ok || r.code === 'ROLE_ALREADY_HELD')
    return (await switchRole('professional', fetcher)) ? 'added' : 'failed';
  const fields = (r.details as { fields?: { rule?: unknown }[] }).fields ?? [];
  return r.status === 400 && fields.some((f) => f.rule === 'name_required')
    ? 'name_required'
    : 'failed';
}

/** Moves the account to a side it already has (`PATCH /me/active-role`). */
export async function switchRole(
  role: 'homeowner' | 'professional',
  fetcher?: typeof fetch,
): Promise<boolean> {
  const r = await memberFetch(
    '/me/active-role',
    z.unknown(),
    { method: 'PATCH', body: { role } },
    fetcher,
  );
  return r.ok;
}

/** Saves the account's name (`PATCH /me`), which adding a role needs. Only success matters here. */
export async function saveAccountName(name: string, fetcher?: typeof fetch): Promise<boolean> {
  const r = await memberFetch('/me', z.unknown(), { method: 'PATCH', body: { name } }, fetcher);
  return r.ok;
}

/** What a failed save says, in plain words. */
export function saveProblemText(r: Extract<MemberResult<unknown>, { ok: false }>): string {
  if (r.status === 0)
    return 'You are offline. What you chose is still here. Try again when you are back online.';
  if (r.status === 429)
    return 'You have made a lot of changes in a short time. Wait a minute and try again.';
  if (r.code === 'COA_REQUIRED') return TRADE_COPY.coa_missing;
  if (r.code === 'CATEGORY_INACTIVE')
    return 'One of the trades you chose is no longer offered. Choose another and save again.';
  if (r.status === 409) return 'This account is suspended, so changes cannot be saved.';
  return "We couldn't save. What you chose is still here. Try again.";
}
