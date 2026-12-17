import { AccessibilityPrefs } from '@tatva/contracts';

/**
 * SMC-29: this browser's copy of the member's accessibility choices, and the attributes they put on
 * <html>. The copy is a first-party cookie so the server can draw the first paint with it; it holds
 * the five choices and whether they still have to reach the account, and nothing about the person.
 * It is removed on sign-out and on a new sign-in.
 */
export const ACCESSIBILITY_COOKIE = 'tatva_accessibility';
const YEAR_S = 365 * 24 * 60 * 60;

export interface SavedAccessibility {
  prefs: AccessibilityPrefs;
  /** True when the last save did not reach the account: it is sent again instead of being lost. */
  pending: boolean;
}

export function encodeAccessibility({ prefs: p, pending }: SavedAccessibility): string {
  const bit = (b: boolean) => (b ? '1' : '0');
  return [p.text_step, p.motion, p.contrast, bit(p.haptics), bit(p.autoplay), bit(pending)].join(
    '.',
  );
}

/** Null for anything this code did not write. */
export function decodeAccessibility(raw: string | null | undefined): SavedAccessibility | null {
  const parts = (raw ?? '').split('.');
  if (parts.length !== 6 || !parts.slice(3).every((b) => b === '0' || b === '1')) return null;
  const [step, motion, contrast, haptics, autoplay, pending] = parts;
  const prefs = AccessibilityPrefs.safeParse({
    text_step: /^\d$/.test(step!) ? Number(step) : -1,
    motion,
    contrast,
    haptics: haptics === '1',
    autoplay: autoplay === '1',
  });
  return prefs.success ? { prefs: prefs.data, pending: pending === '1' } : null;
}

export type AccessibilityAttributes = Partial<
  Record<'data-text-step' | 'data-motion' | 'data-contrast' | 'data-autoplay', string>
>;
/** `data-contrast="system"` is kept: it lets the browser's own request for contrast apply. */
export function accessibilityAttributes(p: AccessibilityPrefs): AccessibilityAttributes {
  return {
    ...(p.text_step > 0 ? { 'data-text-step': String(p.text_step) } : {}),
    ...(p.motion === 'system' ? {} : { 'data-motion': p.motion }),
    'data-contrast': p.contrast,
    ...(p.autoplay ? { 'data-autoplay': 'on' } : {}),
  };
}

const NAMES = ['data-text-step', 'data-motion', 'data-contrast', 'data-autoplay'] as const;
/** Matches ACCESSIBILITY_EVENT in @tatva/ui-web/smc, which this plain module does not import. */
const EVENT = 'tatva-accessibility';

function draw(attributes: AccessibilityAttributes): void {
  const html = document.documentElement;
  for (const name of NAMES) {
    const value = attributes[name];
    if (value === undefined) html.removeAttribute(name);
    else html.setAttribute(name, value);
  }
  window.dispatchEvent(new Event(EVENT));
}

const cookie = (value: string, maxAge: number) => {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${ACCESSIBILITY_COOKIE}=${value}; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure}`;
};

/** Applies the choices to this page at once and keeps them for the next one. */
export function keepAccessibility(saved: SavedAccessibility): void {
  cookie(encodeAccessibility(saved), YEAR_S);
  draw(accessibilityAttributes(saved.prefs));
}

export function forgetAccessibility(): void {
  if (typeof document === 'undefined') return;
  cookie('', 0);
  draw({});
}

export function readKeptAccessibility(): SavedAccessibility | null {
  const found = document.cookie
    .split(';')
    .map((c) => c.trim())
    .find((c) => c.startsWith(`${ACCESSIBILITY_COOKIE}=`));
  return decodeAccessibility(found?.slice(ACCESSIBILITY_COOKIE.length + 1));
}
