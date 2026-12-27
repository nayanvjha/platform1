import {
  AiProviderError,
  type AiCapability,
  type AiProvider,
  type AiProvidersSetting,
} from '@tatva/contracts';
import { isMachineToken, stripPii } from './pii';
import { noWeakerTerms, termsAllowFirm } from './provider-terms';

/**
 * What stands between a firm's work and an AI provider. The registry applies it to every
 * route it resolves, so a new caller cannot leave it out.
 */
export interface FirmGuard {
  /** The one firm the work is for, null for a person's own work. Throws when it is not clear. */
  firm(): string | null;
  /** Read right before each call. `permission` is null when the firm has not allowed AI. */
  state(firmId: string): Promise<FirmAiState>;
  /** The adapter that sends nothing anywhere; it runs in local and test only and needs no approval. */
  offline: string;
}

export interface FirmAiState {
  permission: string | null;
  /** Providers a person has approved after reading their terms (`ai.firm_providers`). */
  approved: readonly string[];
  /** The firm, its staff and its clients, as they are called. */
  names: readonly string[];
}

/** Why a firm's request stopped here. The provider was not called. */
export type FirmRefusal = 'firm_permission' | 'firm_provider' | 'firm_photo';

export class FirmAiRefused extends AiProviderError {
  override name = 'FirmAiRefused';
  constructor(readonly reason: FirmRefusal) {
    super('refused', reason);
  }
}

/**
 * The only requests of a firm that may carry a picture: both pictures are drawn by Tatva from the
 * plan. A photo can show a face, a family picture or a paper with a name on it, and nothing here can
 * say for certain that it does not, so no photo of a firm's client is sent at all.
 */
const DRAWN_BY_TATVA: ReadonlySet<AiCapability> = new Set<AiCapability>([
  'plan_render',
  'room_check',
]);

export const REMOVED_NAME = '[name removed]';

/** Words that are also materials, colours or rooms. Alone they stay; inside a full name they go. */
const DESIGN_WORDS = new Set(
  (
    'teak oak pine ash walnut maple birch rose rosewood wood woods stone glass marble granite mica ' +
    'white black grey gray brown green blue red ivory cream gold golden silver pearl amber ' +
    'hall kitchen bed room rooms bath home house homes interior interiors design designs studio ' +
    'furniture decor and the for with new modern classic royal'
  ).split(' '),
);
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** One pattern for all names: the full name first, then each part that is not a design word. */
export function namePattern(names: readonly string[]): RegExp | null {
  const all = new Set<string>();
  for (const raw of names) {
    const name = raw.trim().replace(/\s+/g, ' ');
    if (name.length < 2) continue;
    all.add(name);
    for (const part of name.split(/[\s.,&/()-]+/))
      if (part.length >= 3 && !DESIGN_WORDS.has(part.toLowerCase())) all.add(part);
  }
  if (all.size === 0) return null;
  const alternatives = [...all]
    .sort((a, b) => b.length - a.length)
    .map((n) => escaped(n).replace(/ /g, '\\s+'));
  // Hindi vowel signs are marks, not letters, so a word ends only where neither follows.
  return new RegExp(
    `(?<![\\p{L}\\p{M}\\p{N}])(?:${alternatives.join('|')})(?![\\p{L}\\p{M}\\p{N}])`,
    'giu',
  );
}

/** Every text of a request without names and contacts. Bytes, numbers and ids pass unchanged. */
export function withoutPeople<T>(value: T, names: RegExp | null): T {
  if (typeof value === 'string') {
    if (isMachineToken(value)) return value;
    const text = stripPii(value).text;
    return (names ? text.replace(names, REMOVED_NAME) : text) as T;
  }
  if (Array.isArray(value)) return value.map((v: unknown) => withoutPeople(v, names)) as T;
  if (value && typeof value === 'object' && !ArrayBuffer.isView(value))
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, withoutPeople(v as unknown, names)]),
    ) as T;
  return value;
}

/** The words of each request type. The rest (model, prompt version, schema, file links) is Tatva's. */
const WORDS = ['user_text', 'instruction', 'negative', 'labels'] as const;

type Request = { capability: AiCapability; images?: unknown[]; references?: unknown[] } & Record<
  string,
  unknown
>;

/** The adapter as a firm's work meets it: checked again before each call, and given no names. */
export function guardedForFirm(adapter: AiProvider, guard: FirmGuard, firmId: string): AiProvider {
  const checked = async <R extends object>(req: R): Promise<R> => {
    const now = await guard.state(firmId);
    if (!now.permission) throw new FirmAiRefused('firm_permission');
    if (!mayServeFirm(adapter, guard, now.approved)) throw new FirmAiRefused('firm_provider');
    const r = req as unknown as Request;
    const pictures = (r.images?.length ?? 0) + (r.references?.length ?? 0) + ('image' in r ? 1 : 0);
    if (pictures > 0 && !DRAWN_BY_TATVA.has(r.capability)) throw new FirmAiRefused('firm_photo');
    const pattern = namePattern(now.names);
    const out: Record<string, unknown> = { ...r };
    for (const key of WORDS) if (key in r) out[key] = withoutPeople(r[key], pattern);
    return out as R;
  };
  return {
    name: adapter.name,
    safety: adapter.safety,
    features: adapter.features,
    analyseImage: async (req) => adapter.analyseImage(await checked(req)),
    generateText: async (req) => adapter.generateText(await checked(req)),
    editImage: async (req) => adapter.editImage(await checked(req)),
    ...(adapter.segment ? { segment: async (req) => adapter.segment!(await checked(req)) } : {}),
    ...(adapter.generateImage
      ? { generateImage: async (req) => adapter.generateImage!(await checked(req)) }
      : {}),
    ...(adapter.upscale ? { upscale: async (req) => adapter.upscale!(await checked(req)) } : {}),
    estimate: (op, req) => adapter.estimate(op, req),
    health: () => adapter.health(),
  };
}

function mayServeFirm(
  adapter: Pick<AiProvider, 'name' | 'features'>,
  guard: Pick<FirmGuard, 'offline'>,
  approved: readonly string[],
): boolean {
  if (adapter.name === guard.offline) return true;
  return (
    !adapter.features.trains_on_inputs &&
    termsAllowFirm(adapter.name) &&
    approved.includes(adapter.name)
  );
}

/** Whether the terms alone would stop this adapter for a firm (no approval can change that). */
export const termsStopFirm = (adapter: AiProvider, offline: string): boolean =>
  adapter.name !== offline && (adapter.features.trains_on_inputs || !termsAllowFirm(adapter.name));

/** A second provider stands in only when it keeps to terms at least as strict as the first. */
export const mayStandIn = (primary: string, fallback: string, offline: string): boolean =>
  fallback === offline || primary === offline || noWeakerTerms(primary, fallback);

/** For a status page or a check before the work starts: why a firm's request would stop, or null. */
export function firmRefusal(
  state: FirmAiState,
  route: { primary: string; fallback?: string | undefined } | undefined,
  providers: AiProvidersSetting,
  offline: string,
): FirmRefusal | null {
  if (!state.permission) return 'firm_permission';
  const ready = [route?.primary, route?.fallback].some(
    (name) =>
      name !== undefined &&
      providers[name]?.enabled === true &&
      (name === offline || (termsAllowFirm(name) && state.approved.includes(name))),
  );
  return ready ? null : 'firm_provider';
}
