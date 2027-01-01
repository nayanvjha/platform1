import { APP_PAGES_AGENT, AppPageAddress, appPageNeeds } from '@tatva/contracts';
import { api, ApiError, NetworkError } from './api';
import { projectHref } from './project-routes';
import { sessionStore } from './session/store';

/**
 * Pages of Tatva's website shown inside the app: a firm's pages, sending a room and the quotation
 * check. The server says where the page is, and only that address gets this phone's session.
 */
export { APP_PAGES_AGENT };

export type AppPageTrouble = 'signed-out' | 'gone' | 'offline' | 'away';
export interface OpenPage {
  uri: string;
  origin: string;
  headers: { Authorization: string };
}

const parts = (url: string) => {
  // Parsed by hand, as in plan-3d-web: React Native's URL is not complete everywhere.
  const m = /^(https?:\/\/[^/?#]+)(\/[^#]*)?/i.exec(url);
  return m ? { origin: m[1]!.toLowerCase(), path: m[2] ?? '/' } : null;
};

export async function openAppPage(page: string): Promise<OpenPage | AppPageTrouble> {
  try {
    const { url } = await api.request('/auth/app-page', {
      method: 'POST',
      body: { page },
      schema: AppPageAddress,
    });
    const at = parts(url);
    const token = await sessionStore.get();
    if (!token) return 'signed-out';
    if (!at || (!__DEV__ && !at.origin.startsWith('https:'))) return 'away';
    return { uri: url, origin: at.origin, headers: { Authorization: `Bearer ${token}` } };
  } catch (e) {
    if (e instanceof NetworkError) return 'offline';
    if (!(e instanceof ApiError)) return 'away';
    return e.status === 401 ? 'signed-out' : e.status === 404 ? 'gone' : 'away';
  }
}

export type Goes =
  /** Stays on the page. */
  | { to: 'here' }
  /** The app has its own screen for this. */
  | { to: 'app'; href: string }
  | { to: 'signed-out' }
  /** The phone's browser, WhatsApp or whatever opens it. */
  | { to: 'out'; url: string }
  | { to: 'nowhere' };

const enc = encodeURIComponent;
/** What a link on such a page does. */
export function whereTo(url: string, origin: string): Goes {
  const at = parts(url);
  if (!at) return { to: 'nowhere' };
  if (at.origin !== origin)
    return at.origin.startsWith('https:') ? { to: 'out', url } : { to: 'nowhere' };
  const [path = '/', query = ''] = at.path.split('?');
  if (appPageNeeds(at.path) || path === '/api/v1/auth/app-page') return { to: 'here' };
  // A photo from a site, shown by the server under its own short-lived address.
  if (/^\/api\/v1\/files\/[\w-]+\/content$/.test(path)) return { to: 'here' };
  if (path === '/sign-in') return { to: 'signed-out' };
  const asked = (name: string) => new RegExp(`(?:^|&)${name}=([\\w-]+)`).exec(query)?.[1];
  const id = /^\/(?:messages|projects)\/([\w-]+)$/.exec(path)?.[1];
  if (path === '/studio/room') {
    const room = asked('room');
    return { to: 'app', href: room ? `/room?id=${enc(room)}` : '/room' };
  }
  if (path === '/studio/plan') {
    const plan = asked('plan');
    return { to: 'app', href: plan ? `/plans/${enc(plan)}` : '/plans' };
  }
  if (id)
    return {
      to: 'app',
      href: path.startsWith('/messages') ? `/messages/${enc(id)}` : projectHref(id),
    };
  return { to: 'out', url };
}

/** What the page hands to the phone, read from a message it posted; null for anything else. */
export type Handed = { type: 'copy'; text: string } | { type: 'file'; name: string; data: string };
export function readHanded(raw: string): Handed | null {
  try {
    const m = JSON.parse(raw) as Record<string, unknown>;
    if (m.tatva !== 1) return null;
    if (m.type === 'copy' && typeof m.text === 'string' && m.text.length <= 20_000)
      return { type: 'copy', text: m.text };
    if (m.type === 'file' && typeof m.name === 'string' && typeof m.data === 'string')
      return { type: 'file', name: safeName(m.name), data: m.data };
  } catch {
    // Not a message of ours.
  }
  return null;
}
const safeName = (name: string) =>
  name
    .replace(/[^\w. -]+/g, '-')
    .replace(/^\.+/, '')
    .slice(-80) || 'tatva-file';

/**
 * A page in an app cannot copy, save a file or open a tab by itself. Runs before the page's own
 * script and hands the first two to the app; without a tab, the page goes to the address itself and
 * the app sees where that leads.
 */
export const PAGE_HELP = `(function(){
  if (window.__tatvaApp) return; window.__tatvaApp = 1;
  var post = function(m){ m.tatva = 1; window.ReactNativeWebView.postMessage(JSON.stringify(m)); };
  var copy = { writeText: function(t){ post({ type: 'copy', text: String(t) }); return Promise.resolve(); } };
  try { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: copy }); } catch (e) {}
  window.open = function(u){ if (u) window.location.assign(u); return null; };
  var files = {}, make = URL.createObjectURL.bind(URL), click = HTMLAnchorElement.prototype.click;
  URL.createObjectURL = function(b){ var u = make(b); if (b instanceof Blob) files[u] = b; return u; };
  HTMLAnchorElement.prototype.click = function(){
    var b = this.download && files[this.href];
    if (!b) return click.call(this);
    var name = this.download, r = new FileReader();
    delete files[this.href];
    r.onload = function(){ post({ type: 'file', name: name, data: String(r.result).split(',')[1] || '' }); };
    r.readAsDataURL(b);
  };
})(); true;`;
