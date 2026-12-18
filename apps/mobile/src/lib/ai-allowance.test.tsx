import { render, screen } from '@testing-library/react-native';
import type { AiAllowance, AiAllowanceEntry } from '@tatva/contracts';
import type * as ApiModule from '@/lib/api';
import { ALLOWANCE, USAGE } from '@/components/ai/copy';
import { UsageMeter } from '@/components/ai/UsageMeter';
import { loadAiAllowance } from './ai';

// AI-10 (FR-2, FR-4, section 6 offline): the allowance counter, its date, the warning wording, the
// offline copy, and no paywall words anywhere. Tests live outside src/app (expo-router).

type Opts = { method?: string };
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (path: string, opts?: Opts) => mockRequest(path, opts) } };
});

const mockCache = new Map<string, { value: unknown; savedAt: string }>();
jest.mock('./offline-cache', () => ({
  writeCache: (key: string, value: unknown) =>
    mockCache.set(key, { value, savedAt: '2026-12-18T05:00:00.000Z' }),
  readCache: (key: string) => Promise.resolve(mockCache.get(key) ?? null),
}));

const entry = (over: Partial<AiAllowanceEntry> = {}): AiAllowanceEntry => ({
  capability: 'room_redesign',
  limit: 10,
  used: 3,
  remaining: 7,
  warn_at: 2,
  period_days: 30,
  next_free_at: '2027-01-14T00:00:00.000Z',
  ...over,
});

describe('AI-10 allowance meter', () => {
  it('FR-2: "7 of 10 designs left" with the day more free up', () => {
    render(<UsageMeter status={undefined} allowance={entry()} />);
    expect(screen.getByText('7 of 10 designs left.')).toBeTruthy();
    expect(screen.getByText('More free up on Thu 14 Jan 2027.')).toBeTruthy();
    expect(screen.queryByTestId('usage-meter-updated')).toBeNull();
  });

  it('at the warning point the same words carry the icon and the warning tone', () => {
    render(<UsageMeter status={undefined} allowance={entry({ used: 8, remaining: 2 })} />);
    const meter = screen.getByTestId('usage-meter');
    expect(meter.props.accessibilityLabel).toBe(
      '2 of 10 designs left. More free up on Thu 14 Jan 2027.',
    );
    expect(screen.getByText('2 of 10 designs left.')).toBeTruthy();
  });

  it('none left draws nothing: the limit panel says it with the date', () => {
    render(<UsageMeter status={undefined} allowance={entry({ used: 10, remaining: 0 })} />);
    expect(screen.queryByTestId('usage-meter')).toBeNull();
  });

  it('one design reads in the singular', () => {
    render(
      <UsageMeter status={undefined} allowance={entry({ limit: 1, used: 0, remaining: 1 })} />,
    );
    expect(screen.getByText('1 of 1 design left.')).toBeTruthy();
  });

  it('without an allowance the meter is exactly as before (switch off)', () => {
    render(
      <UsageMeter
        status={{ enabled: true, remaining: 12, warn_at: 2, reset_at: '2026-11-01T00:00:00.000Z' }}
      />,
    );
    expect(screen.getByText('12 Tatva AI designs left · Resets Sun 1 Nov 2026')).toBeTruthy();
  });

  it('an offline copy says when it was last updated', () => {
    render(
      <UsageMeter status={undefined} allowance={entry()} savedAt="2026-12-18T05:00:00.000Z" />,
    );
    expect(screen.getByTestId('usage-meter-updated')).toBeTruthy();
  });
});

describe('AI-10 loadAiAllowance', () => {
  const body: AiAllowance = {
    capabilities: [entry()],
    paused: false,
    first_free_available: false,
  };

  beforeEach(() => {
    mockRequest.mockReset();
    mockCache.clear();
  });

  it('reads GET /ai/allowance and keeps a copy', async () => {
    mockRequest.mockResolvedValueOnce(body);
    const load = await loadAiAllowance();
    expect(mockRequest.mock.calls[0]?.[0]).toBe('/ai/allowance');
    expect(load).toEqual({ kind: 'ready', allowance: body, savedAt: null });
    expect(mockCache.size).toBe(1);
  });

  it('offline: the last good copy with its time, else failed', async () => {
    mockRequest.mockResolvedValueOnce(body);
    await loadAiAllowance();
    mockRequest.mockRejectedValueOnce(new Error('offline'));
    expect(await loadAiAllowance()).toEqual({
      kind: 'ready',
      allowance: body,
      savedAt: '2026-12-18T05:00:00.000Z',
    });
    mockCache.clear();
    mockRequest.mockRejectedValueOnce(new Error('offline'));
    expect(await loadAiAllowance()).toEqual({ kind: 'failed' });
  });
});

describe('AI-10 AC-8 no payment words', () => {
  it('the allowance and usage copy never offers a price, plan, top-up or upgrade', () => {
    const words = [
      ALLOWANCE.left(7, 10, 'designs'),
      ALLOWANCE.frees('14 Jan'),
      ALLOWANCE.costLine,
      ALLOWANCE.lastUpdated('4:12 pm'),
      USAGE.plenty(3, 'designs', '14 Jan'),
      USAGE.low(2),
    ].join(' ');
    expect(words).not.toMatch(/₹|rs\.?\s|rupee|price|pay|buy|plan|top.?up|upgrade|pro\b|credit/i);
  });
});
