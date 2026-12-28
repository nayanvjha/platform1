import { LegalNoticeList } from '@tatva/contracts';
import { Linking } from 'react-native';
import { api } from './api';
import { API_BASE_URL } from './config';

/**
 * Links out of the app (D-DA-S-07, D-DA-A-09). The legal and help pages are on Tatva's own website in
 * every build; the web app does not serve them. Every other page (Plan Studio, the 3D view) is on the
 * web app: EXPO_PUBLIC_SITE_URL, else the address share links use. The support address waits for the
 * founder (MVP-D-046, D-P3-27).
 */
const PAGES = 'https://tatvaenvironment.com';
const onPages = (path: string) => /^\/(legal|help|trust)(\/|$)/.test(path);
const SITE =
  (process.env.EXPO_PUBLIC_SITE_URL || process.env.EXPO_PUBLIC_PUBLIC_WEB_URL || '').replace(
    /\/+$/,
    '',
  ) || null;
export const SUPPORT_EMAIL = process.env.EXPO_PUBLIC_SUPPORT_EMAIL || null;

const join = (base: string, path: string) =>
  `${base.replace(/\/+$/, '')}${path.startsWith('/') ? path : `/${path}`}`;

/** A page on the website, falling back to the API origin. Notice `body_url` values are paths. */
export function siteUrl(path: string): string {
  if (/^https?:\/\//.test(path)) return path;
  if (onPages(path)) return join(PAGES, path);
  return join(SITE ?? new URL(API_BASE_URL).origin, path);
}

/** A page on the website, or null when it is a web app page and no web address is set. */
export function websiteUrl(path: string): string | null {
  if (onPages(path)) return join(PAGES, path);
  return SITE ? join(SITE, path) : null;
}

/** Opens the current notice of one kind; falls back to the site path when the list fails. */
export async function openNotice(kind: 'privacy' | 'terms'): Promise<void> {
  let path = `/legal/${kind}`;
  try {
    const list = await api.request('/legal/notices/current', { schema: LegalNoticeList });
    path = list.data.find((n) => n.kind === kind)?.body_url ?? path;
  } catch {
    // The site path still shows the notice.
  }
  await Linking.openURL(siteUrl(path));
}

/** "Need help?" and "Didn't get a code?" open the help page for sign-in. */
export function openSignInHelp(): void {
  void Linking.openURL(siteUrl('/help/sign-in'));
}

/** mailto link with a subject, or null while no support address is set. */
export function supportMailto(subject: string): string | null {
  return SUPPORT_EMAIL ? `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}` : null;
}
