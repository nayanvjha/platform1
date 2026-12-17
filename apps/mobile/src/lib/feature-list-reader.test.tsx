import { CLIENT_FEATURE, HEADER } from '@tatva/contracts';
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
