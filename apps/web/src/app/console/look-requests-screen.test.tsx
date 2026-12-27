import type { AdminLookRequest } from '@tatva/contracts';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/look-requests',
  useSearchParams: () => new URLSearchParams(),
}));
const mockGet = vi.fn<(path: string) => Promise<unknown>>();
vi.mock('@/lib/admin-api', () => ({ adminGet: (path: string) => mockGet(path) }));
vi.mock('@/lib/admin-session', () => ({
  requireStaff: () => Promise.resolve({ role: 'support' }),
  signInAgain: vi.fn(),
}));

const { ToastProvider } = await import('@/components/ui/Toast');
const { default: LookRequestsPage } = await import('./(app)/look-requests/page');
const { navFor } = await import('@/components/admin/nav');

/** INT-03 FR-8 look requests in the console. TEST FIXTURES only. */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const row: AdminLookRequest = {
  id: id(1),
  member: { id: id(2), name: 'TEST Asha' },
  trade: 'Plumber',
  styles: ['Warm', 'Classic'],
  budget_band: '5_to_15l',
  city: 'navi-mumbai',
  note: 'TEST a calm bedroom',
  status: 'new',
  handled_by: null,
  handled_at: null,
  created_at: '2026-12-20T10:00:00.000Z',
};
const counts = { new: 1, contacted: 0, closed: 3 };
const page = async (search: Record<string, string> = {}) =>
  renderToStaticMarkup(
    <ToastProvider>
      {(await LookRequestsPage({ searchParams: Promise.resolve(search) })) as ReactElement}
    </ToastProvider>,
  ).replace(/&#x27;/g, "'");

describe('INT-03 look requests in the console', () => {
  it('shows what is needed, links to the person record, and offers the next steps', async () => {
    mockGet.mockResolvedValue({ ok: true, data: { data: [row], counts } });
    const out = await page();
    expect(mockGet).toHaveBeenLastCalledWith('/look-requests?status=new');
    for (const words of [
      'Looks: Warm, Classic',
      'Budget: 5 to 15 lakh rupees',
      'City: Navi Mumbai',
      'Note: TEST a calm bedroom',
      `href="/people/${id(2)}"`,
      'Mark contacted: request from TEST Asha',
      'Close: request from TEST Asha',
      '1 request',
    ])
      expect(out).toContain(words);
    expect(out).not.toContain('Open again');
  });

  it('reads the chosen status, falls back to new, and says when it could not load', async () => {
    mockGet.mockResolvedValue({ ok: true, data: { data: [], counts } });
    await page({ status: 'contacted' });
    expect(mockGet).toHaveBeenLastCalledWith('/look-requests?status=contacted');
    expect(await page({ status: 'nonsense' })).toContain('No new requests.');
    expect(mockGet).toHaveBeenLastCalledWith('/look-requests?status=new');
    mockGet.mockResolvedValue({ ok: false, status: 500 });
    expect(await page()).toContain("We couldn't load the requests.");
  });

  it('is in the menu for every staff role, as the API allows', () => {
    for (const role of ['ops', 'support', 'super_admin'] as const)
      expect(
        navFor(role)
          .flatMap((g) => g.items)
          .map((i) => i.href),
      ).toContain('/look-requests');
  });
});
