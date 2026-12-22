// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mockFetch = vi.fn<(path: string, ...rest: unknown[]) => Promise<unknown>>();
vi.mock('@/lib/member-api', () => ({
  memberFetch: (path: string, ...rest: unknown[]) => mockFetch(path, ...rest),
}));
import { compareFacts, compareRows, ShortlistPanel } from './ShortlistPanel';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const entry = (n: number, over = {}) => ({
  professional_id: id(n),
  available: true,
  slug: `p${n}`,
  display_name: `Pro ${n}`,
  business_name: null,
  trade: 'Interior designer',
  note: null,
  added_at: '2026-12-19T00:00:00.000Z',
  ...over,
});
const col = (n: number) => ({
  ...entry(n),
  areas: ['Indiranagar'],
  budget_bands: ['5_to_15l'],
  languages: ['en'],
  years_experience: 6,
  first_reply_median_s: null,
  verified_claims: [],
  published_projects: 2,
  completed_jobs: 0,
  rating_avg: null,
  review_count: null,
  price_from_paise: null,
  price_basis: null,
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let box: HTMLElement;
const show = async (el: React.ReactElement) => {
  box = document.createElement('div');
  document.body.appendChild(box);
  root = createRoot(box);
  await act(async () => {
    root!.render(el);
    await new Promise((r) => setTimeout(r, 0));
  });
};
const click = async (el: Element) => {
  await act(async () => {
    (el as HTMLElement).click();
    await new Promise((r) => setTimeout(r, 0));
  });
};
const boxes = () => [...box.querySelectorAll('input[type=checkbox]')];
const button = (re: RegExp) =>
  [...box.querySelectorAll('button')].find(
    (b) => re.test(b.textContent ?? '') || re.test(b.getAttribute('aria-label') ?? ''),
  );
afterEach(() => {
  act(() => root?.unmount());
  box?.remove();
  mockFetch.mockReset();
});

describe('ShortlistPanel', () => {
  it('draws nothing while the switch is off', async () => {
    mockFetch.mockResolvedValue({ ok: false, code: 'NOT_FOUND' });
    await show(<ShortlistPanel projectId={id(1)} />);
    expect(mockFetch).toHaveBeenCalled();
    expect(box.textContent).toBe('');
  });

  it('draws nothing for a member who cannot open the list', async () => {
    mockFetch.mockResolvedValue({ ok: false, code: 'PROJECT_NOT_FOUND' });
    await show(<ShortlistPanel projectId={id(1)} />);
    expect(box.textContent).toBe('');
  });

  it('compares two picked, lists facts and names no winner', async () => {
    mockFetch.mockImplementation((path: string) =>
      Promise.resolve(
        path.includes('compare')
          ? { ok: true, data: { columns: [col(1), col(2)], can_edit: true } }
          : { ok: true, data: { entries: [entry(1), entry(2)], limit: 10, can_edit: true } },
      ),
    );
    await show(<ShortlistPanel projectId={id(9)} />);
    expect(box.textContent).toContain('Pro 1');
    expect(button(/^Compare/)!.disabled).toBe(true);
    await click(boxes()[0]!);
    await click(boxes()[1]!);
    await click(button(/Compare 2 selected/)!);
    expect(box.querySelector('[data-testid="shortlist-compare"]')).toBeTruthy();
    // What is the same for all folds away from the table.
    expect(box.querySelector('details')!.textContent).toContain('Interior designer');
    // Consultations off: the column opens the profile and says so.
    expect(box.textContent).not.toContain('Request a consultation');
    expect(box.querySelector('table a')!.getAttribute('href')).toBe('/professionals/p1');
    expect(box.textContent).toContain('Not enough replies yet');
    expect(box.querySelector('table')!.textContent).not.toMatch(/best|winner|recommended/i);
    expect(mockFetch.mock.calls.at(-1)![0]).toContain(`ids=${id(1)},${id(2)}`);
  });

  it('starts a consultation with this project from an entry and from a column (HZ-09)', async () => {
    const gone = entry(3, { available: false, slug: null, display_name: null });
    mockFetch.mockImplementation((path: string) =>
      Promise.resolve(
        path.includes('compare')
          ? { ok: true, data: { columns: [col(1), col(2)], can_edit: true } }
          : path.startsWith('/me/')
            ? { ok: true, data: { entries: [], limit: 10, can_edit: true } }
            : {
                ok: true,
                data: { entries: [entry(1), entry(2), gone], limit: 10, can_edit: true },
              },
      ),
    );
    await show(<ShortlistPanel projectId={id(9)} consultation />);
    const hrefs = (within: string) =>
      [...box.querySelectorAll(`${within} a`)].map((a) => a.getAttribute('href'));
    const both = [1, 2].map((n) => `/professionals/p${n}/enquire?project=${id(9)}`);
    expect(hrefs('ul')).toEqual(both);
    await click(boxes()[0]!);
    await click(boxes()[1]!);
    await click(button(/Compare 2 selected/)!);
    expect(hrefs('table')).toEqual(both);
  });

  it('hides Remove for a view-only member', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      data: { entries: [entry(1)], limit: 10, can_edit: false },
    });
    await show(<ShortlistPanel projectId={id(9)} />);
    expect(box.textContent).toContain('Pro 1');
    expect(button(/Remove/)).toBeUndefined();
    expect(button(/note/i)).toBeUndefined();
  });

  it('says rating in words only while reviews are on, and keeps differences in the table', () => {
    const rated = { ...col(1), rating_avg: 4.25, review_count: 4 };
    const { differing } = compareRows([rated, { ...col(2), review_count: 0 }]);
    expect(differing.find((r) => r.label === 'Rating')!.values).toEqual([
      '4.3 from 4 reviews',
      'No reviews yet',
    ]);
    expect(compareFacts(col(1)).map(([l]) => l)).not.toContain('Rating');
    expect(compareFacts(col(1)).find(([l]) => l === 'Languages')![1]).toBe('English');
  });

  it('keeps the facts in one fixed order', () => {
    expect(compareFacts(col(1)).map(([l]) => l)).toEqual([
      'Trade',
      'Works in',
      'Budgets',
      'Languages',
      'Experience',
      'Typical price from',
      'Typical first reply',
      'Checked by Tatva',
      'Projects shown',
      'Jobs done on Tatva',
      'Your note',
    ]);
  });
});
