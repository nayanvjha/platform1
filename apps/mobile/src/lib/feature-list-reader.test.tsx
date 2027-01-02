import { CLIENT_FEATURE, HEADER } from '@tatva/contracts';
import { APP_JOB_FIELDS, CLIENT_FEATURES } from '@/lib/api/client';
import { currentFeatures, refreshFeatures, resetFeatures } from '@/lib/features';

/**
 * `GET /app/features` through the real API client; only HTTP is replaced. A newer server names
 * switches this build does not know: the phone says it can read them and keeps the ones it knows.
 * Refusing the list would leave only the four `/app/flags` switches.
 */
const mockSent: { path: string; words: string[] }[] = [];
jest.mock('@/lib/api', () => {
  const on = { state: 'on', missing: [] };
  global.fetch = ((input: string, init?: { headers?: Record<string, string> }) => {
    mockSent.push({
      path: new URL(input).pathname.replace('/api/v1', ''),
      words: (init?.headers?.['x-tatva-client-features'] ?? '').split(','),
    });
    return Promise.resolve(
      new Response(
        JSON.stringify({ flags: { collections: on, smc_journey: on, a_later_switch: on } }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
  }) as unknown as typeof fetch;
  return jest.requireActual<object>('@/lib/api');
});

it('reads a list that names a switch it does not know, without falling back to /app/flags', async () => {
  resetFeatures();
  await refreshFeatures();
  expect(Object.keys(currentFeatures()).sort()).toEqual(['collections', 'smc_journey']);
  expect(mockSent.map((s) => s.path)).toEqual(['/app/features']);
  expect(HEADER.clientFeatures).toBe('x-tatva-client-features');
  expect(mockSent[0]?.words).toContain(CLIENT_FEATURE.openFlags);
});

it('names every newer shape it reads: without the word the server leaves the field out', () => {
  // 088, 004 and 014, 007: each key goes only to an app that says it can read it.
  expect(CLIENT_FEATURES.split(',')).toEqual(
    expect.arrayContaining([CLIENT_FEATURE.jobPhoto, CLIENT_FEATURE.personTrade]),
  );
  expect(APP_JOB_FIELDS).toContain('agreed_total_paise');
  // The server reads at most 1600 characters and 80 words of the list.
  expect(CLIENT_FEATURES.length).toBeLessThan(1600);
  expect(CLIENT_FEATURES.split(',').length).toBeLessThanOrEqual(80);
  // A server from before 2 Jan 2027 reads 800 characters and 40 words: what it knows is in them.
  const older = CLIENT_FEATURES.slice(0, 800).split(',').slice(0, 40);
  expect(older).toContain(CLIENT_FEATURE.aiGate);
  expect(older).not.toContain(CLIENT_FEATURE.libraryReferences);
});
