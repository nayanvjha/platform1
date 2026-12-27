/**
 * The server signs a new address for a picture each time it is asked, good for five minutes. The
 * phone knows a picture by its address, so a page that asked again downloaded every photo again
 * and blinked. While the address already given has enough time left, the same picture keeps it.
 */
const KEEP_MS = 120_000; // of the 300 s an address lives, so one kept has at least 180 s left
const MOST = 600;
/** What signing changes each time; the rest of the address says which picture, and how. */
const SIGNING = /[?&]X-Amz-(?:Algorithm|Credential|Date|Expires|Security-Token|Signature)=[^&]*/gi;

const given = new Map<string, { url: string; at: number }>();

function steady(url: string, now: number): string {
  // Pictures only: a file to download says when its own address ends.
  if (!/[?&]response-content-type=image/i.test(url) || /content-disposition/i.test(url)) return url;
  if (!/[?&]X-Amz-Expires=300(?:&|$)/i.test(url)) return url;
  const key = url.replace(SIGNING, '');
  const had = given.get(key);
  if (had && now >= had.at && now - had.at < KEEP_MS) return had.url;
  given.delete(key);
  given.set(key, { url, at: now });
  if (given.size > MOST) given.delete(given.keys().next().value!);
  return url;
}

/** The same answer, with the picture addresses the phone already holds. The answer is not changed. */
export function steadyPhotos<T>(value: T, now = Date.now()): T {
  if (typeof value === 'string') {
    return (value.startsWith('http') && value.includes('X-Amz-') ? steady(value, now) : value) as T;
  }
  if (Array.isArray(value)) return value.map((v: unknown) => steadyPhotos(v, now)) as T;
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([k, v]: [string, unknown]) => [k, steadyPhotos(v, now)]),
  ) as T;
}

/** Tests only. */
export const forgetSteadyPhotos = () => given.clear();
