import { AppFeatures, CLIENT_FEATURE, HEADER, LookResults } from '@tatva/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFeatures } from '@/components/ai-helpers/ai-client';
import { publicGet } from './admin-api';
import { publicPost, publicRead } from './public-api';

vi.mock('next/headers', () => ({
  headers: () => Promise.resolve(new Headers()),
  cookies: () => Promise.resolve({ get: () => undefined }),
}));

/**
 * Every way the website reads `GET /app/features`. Staging, 17 Dec 2026: a newer server named seven
 * switches the site did not know, the site refused the list, and its menus went.
 */
const on = { state: 'on', missing: [] };
const answer = { flags: { collections: on, smc_journey: on, a_later_switch: on } };
const fetched = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubEnv('API_INTERNAL_URL', 'http://api.test');
  fetched.mockImplementation(() => Promise.resolve(Response.json(answer)));
  vi.stubGlobal('fetch', fetched);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetched.mockReset();
});

const readers: [string, () => Promise<AppFeatures | null>][] = [
  [
    'public pages',
    async () => {
      const r = await publicRead('/app/features', AppFeatures);
      return r.kind === 'ok' ? r.data : null;
    },
  ],
  ['the console', () => publicGet('/app/features', AppFeatures)],
  [
    'member pages',
    async () => {
      const r = await readFeatures(fetched);
      return r.ok ? r.data : null;
    },
  ],
];

describe.each(readers)('the feature list on %s', (_name, read) => {
  it('asks for every switch and keeps the ones it knows', async () => {
    expect((await read())?.flags).toEqual({ collections: on, smc_journey: on });
    const sent = new Headers(fetched.mock.calls[0]?.[1]?.headers).get(HEADER.clientFeatures);
    expect(sent?.split(',')).toContain(CLIENT_FEATURE.openFlags);
  });
});

it('a visitor with no session is told of nearby cities for a look (INT-03 FR-8)', async () => {
  await publicPost('/professionals/for-look', { city: 'gurugram' }, LookResults);
  const sent = new Headers(fetched.mock.calls[0]?.[1]?.headers).get(HEADER.clientFeatures);
  expect(sent?.split(',')).toContain(CLIENT_FEATURE.lookNearby);
});
