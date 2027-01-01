// @vitest-environment jsdom
import { MEMBER_SESSION_COOKIE } from '@tatva/contracts';
import { nobodyInCity } from '@tatva/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** INT-01 FR-6: the directory opened from a project starts in the project's city. */
const io = vi.hoisted(() => ({
  read: vi.fn(),
  post: vi.fn(),
  request: vi.fn(),
  context: true,
  session: true,
}));
vi.mock('@/lib/signed-in', () => ({ visitorRead: io.read, visitorPost: io.post }));
vi.mock('@/lib/public-api', () => ({ publicRead: () => Promise.resolve({ kind: 'gone' }) }));
vi.mock('@/lib/public-pages', () => ({ loadCardBadges: () => Promise.resolve(new Map()) }));
vi.mock('@/lib/site-features', () => ({
  readAppFeatures: () => Promise.resolve({ flags: { mvx_directory_v2: { state: 'on' } } }),
  siteFeatures: () =>
    Promise.resolve({ memberShell: true, ...(io.context ? { projectContext: true } : {}) }),
}));
vi.mock('next/headers', () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) =>
        io.session && name === MEMBER_SESSION_COOKIE ? { name, value: 'x' } : undefined,
    }),
}));
vi.mock('next/navigation', () => ({
  redirect: vi.fn(),
  useRouter: () => ({}),
  usePathname: () => '/professionals',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('./actions', () => ({ applyFilters: '/', forgetPincode: vi.fn() }));
vi.mock('@/components/directory/ApplyFilters', () => ({ ApplyFilters: () => null }));
vi.mock('@/components/directory/MemberDirectory', () => ({
  MemberDirectory: ({ request }: { request: unknown }) => {
    io.request(request);
    return null;
  },
}));
const { default: Page } = await import('./page');

const ID = '11111111-1111-4111-8111-111111111111';
const show = async (params: Record<string, string>) => {
  const host = document.createElement('div');
  host.innerHTML = renderToStaticMarkup(await Page({ searchParams: Promise.resolve(params) }));
  return host;
};
const sent = () => io.request.mock.lastCall?.[0] as Record<string, unknown>;

beforeEach(() => {
  vi.clearAllMocks();
  io.context = true;
  io.session = true;
  io.post.mockResolvedValue({ kind: 'ok', data: { data: [], next_cursor: null, meta: null } });
  io.read.mockResolvedValue({
    kind: 'ok',
    data: {
      context_version: 1,
      project: { id: ID, name: 'My home', kind: 'project' },
      place: { city: 'Gurgaon' },
    },
  });
});

describe('the directory opened from a project', () => {
  it('starts in the city of the project, and says so with a chip that takes it away', async () => {
    const host = await show({ project: ID, budget: 'under_5l' });
    expect(sent()).toMatchObject({ city: 'gurugram', budget_band: 'under_5l' });
    expect(sent()).not.toHaveProperty('project');
    const chip = host.querySelector('[data-testid="city-chip"]')!;
    expect(chip.textContent).toBe('Gurugram');
    expect(chip.getAttribute('aria-label')).toBe('Remove filter: Gurugram');
    expect(chip.getAttribute('href')).toBe(`/professionals?budget=under_5l&project=${ID}&city=any`);
    // Applying other filters keeps both.
    const kept = [...host.querySelectorAll<HTMLInputElement>('form input[type="hidden"]')];
    expect(kept.map((i) => [i.name, i.value])).toEqual([
      ['project', ID],
      ['city', 'gurugram'],
    ]);
  });

  it('does not choose the city again once it was taken away', async () => {
    const host = await show({ project: ID, city: 'any' });
    expect(io.read).not.toHaveBeenCalled();
    expect(sent()).not.toHaveProperty('city');
    expect(host.querySelector('[data-testid="city-chip"]')).toBeNull();
  });

  it('asks for a project when there is none, and reads none', async () => {
    const host = await show({});
    expect(host.textContent).toContain('Choose a project');
    expect(io.read).not.toHaveBeenCalled();
  });

  it('lists everyone when the project cannot be read or holds no city', async () => {
    io.read.mockResolvedValue({ kind: 'gone' });
    await show({ project: ID });
    expect(sent()).not.toHaveProperty('city');
  });

  it('is as it was while the switch is off, and for a guest', async () => {
    io.context = false;
    const off = await show({ project: ID });
    expect(off.textContent).not.toContain('Choose a project');
    expect(sent()).not.toHaveProperty('city');
    io.context = true;
    io.session = false;
    const guest = await show({ project: ID });
    expect(guest.textContent).not.toContain('Choose a project');
    expect(io.read).not.toHaveBeenCalled();
  });
});

it('says in the open when the city that was typed was left out', async () => {
  const line = nobodyInCity('Noida');
  io.context = false;
  io.post.mockResolvedValue({
    kind: 'ok',
    data: {
      data: [],
      next_cursor: null,
      meta: { ordering_explained: 'A', filter_lines: [line], result_count: 2, relax: [] },
    },
  });
  const host = await show({ q: 'plumber noida' });
  const said = [...host.querySelectorAll('p')].filter((x) => x.textContent === line);
  expect(said.some((x) => !x.closest('details'))).toBe(true);
});
