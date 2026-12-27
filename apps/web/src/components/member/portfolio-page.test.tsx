// @vitest-environment jsdom
import { PortfolioProjectList } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** UX-08 FR-1: a professional's portfolio on the web (TEST FIXTURES only). */
const memberFetch = vi.fn<(path: string) => Promise<unknown>>();
vi.mock('@/lib/member-api', () => ({ memberFetch: (path: string) => memberFetch(path) }));
const { PortfolioPage } = await import('./PortfolioPage');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  memberFetch.mockReset();
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const show = () => act(() => Promise.resolve(root.render(<PortfolioPage />)));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const project = (n: number, over: Record<string, unknown> = {}) => ({
  id: id(n),
  title: `Project ${n}`,
  status: 'published',
  moderation_hidden: false,
  public: true,
  public_reason: null,
  cover_image_url: null,
  room_type: 'kitchen',
  locality: { id: id(90), name: 'Sector 56' },
  year: 2026,
  image_count: 3,
  ready_image_count: 3,
  held_image_count: 0,
  checking_image_count: 0,
  ai_edited: false,
  rights_confirmed: true,
  sort_order: n,
  first_published_at: null,
  published_at: null,
  created_at: '2026-12-22T09:30:00.000Z',
  updated_at: '2026-12-22T09:30:00.000Z',
  ...over,
});
const list = (...data: unknown[]) => ({ ok: true, data: PortfolioProjectList.parse({ data }) });

it('shows every project in its own state, and only a public one opens', async () => {
  memberFetch.mockResolvedValue(
    list(
      project(1),
      project(2, { public: false, public_reason: 'not_verified' }),
      project(3, { status: 'draft', public: false, image_count: 1, checking_image_count: 1 }),
      project(4, { status: 'hidden', public: false, moderation_hidden: true }),
      project(5, { status: 'held_for_review', public: false, held_image_count: 1 }),
    ),
  );
  await show();
  const text = [...host.querySelectorAll('li')].map((l) => l.textContent);
  expect(text[0]).toContain('Kitchen · Sector 56 · 2026');
  expect(text[0]).toContain('Published');
  expect(text[1]).toContain('Published (not public yet)');
  expect(text[2]).toContain('1 photo · 1 being checked');
  expect(text[2]).toContain('Draft');
  expect(text[3]).toContain('Removed by Tatva.');
  expect(text[4]).toContain('Held for review');
  expect([...host.querySelectorAll('li a')].map((a) => a.getAttribute('href'))).toEqual([
    `/portfolio/${id(1)}`,
  ]);
});

it('HZ-04: a draft whose client has the request says it waits for them', async () => {
  const drafts = list(
    project(1, { status: 'draft', public: false }),
    project(2, { status: 'draft', public: false }),
    project(3),
  );
  memberFetch.mockImplementation((path) =>
    Promise.resolve(
      path.endsWith('/portfolio-consents')
        ? {
            ok: true,
            data: {
              data: [1, 3].map((n) => ({
                portfolio_project_id: id(n),
                requested_at: '2026-12-26T09:30:00.000Z',
              })),
            },
          }
        : drafts,
    ),
  );
  await act(() => Promise.resolve(root.render(<PortfolioPage consent />)));
  const text = [...host.querySelectorAll('li')].map((l) => l.textContent);
  expect(text[0]).toContain('Waiting for client');
  expect(text[0]).toContain('You can publish it once your client agrees.');
  expect(text[1]).toContain('Draft');
  // Only a draft waits: what is public is public.
  expect(text[2]).toContain('Published');
});

it('while asking is off, nothing about clients is read', async () => {
  memberFetch.mockResolvedValue(list(project(1, { status: 'draft', public: false })));
  await show();
  expect(memberFetch).toHaveBeenCalledTimes(1);
  expect(host.textContent).toContain('Draft');
});

it('says where to start with none, and that a homeowner has none', async () => {
  memberFetch.mockResolvedValue(list());
  await show();
  expect(host.textContent).toContain('Add your first project in the Tatva app');
  act(() => root.unmount());
  root = createRoot(host);
  memberFetch.mockResolvedValue({ ok: false, status: 403 });
  await show();
  expect(host.textContent).toContain('A portfolio is not available for this account.');
});

it('a failure offers to try again, and trying again loads it', async () => {
  memberFetch.mockResolvedValueOnce({ ok: false, status: 500 });
  await show();
  expect(host.textContent).toContain("We couldn't load your portfolio");
  memberFetch.mockResolvedValue(list(project(1)));
  await act(() => Promise.resolve(host.querySelector('button')!.click()));
  expect(host.textContent).toContain('Project 1');
});
