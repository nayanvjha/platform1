import { cookies } from 'next/headers';
import {
  ACCESSIBILITY_COOKIE,
  accessibilityAttributes,
  type AccessibilityAttributes,
  decodeAccessibility,
} from './accessibility';
import { MEMBER_SESSION_COOKIE } from '@tatva/contracts';
import { readAppFeatures } from './site-features';

/** SMC-29: `smc_accessibility_settings`. A switch that cannot be read is off. */
export async function accessibilityOn(): Promise<boolean> {
  const flags = await readAppFeatures();
  return (flags?.flags.smc_accessibility_settings?.state ?? 'off') === 'on';
}

/**
 * The attributes for <html>: none for a visitor, for a browser without a saved copy (so most pages
 * ask nothing extra of the API), or while the switch is off.
 */
export async function savedAccessibility(): Promise<AccessibilityAttributes> {
  const jar = await cookies();
  if (!jar.get(MEMBER_SESSION_COOKIE)) return {};
  const saved = decodeAccessibility(jar.get(ACCESSIBILITY_COOKIE)?.value);
  if (!saved || !(await accessibilityOn())) return {};
  return accessibilityAttributes(saved.prefs);
}
