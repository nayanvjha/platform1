import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, expect, it, vi } from 'vitest';
import type * as PublicPages from '@/lib/public-pages';
import type { PortfolioProjectPublic } from '@tatva/contracts';
import { SAMPLE_IMAGES, SAMPLE_PROFILE } from '@/components/public/samples';

/** PT-10: a member reports a project from its own page; a visitor sees the page as before. */
const PROJECT = {
  id: '00000000-0000-4000-8000-000000000401',
  title: 'TEST Hall',
  description: null,
  room_type: null,
  locality: null,
  year: null,
  ai_edited: false,
  cover_image_id: null,
  images: SAMPLE_IMAGES,
  professional: SAMPLE_PROFILE,
} as unknown as PortfolioProjectPublic;
let member = false;
let follows = false;
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('not_found');
  },
  permanentRedirect: () => {
    throw new Error('moved');
  },
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock('next/headers', () => ({
  cookies: () => Promise.resolve({ get: () => (member ? { value: 'x' } : undefined) }),
  headers: () => Promise.resolve(new Headers()),
}));
vi.mock('@/lib/public-pages', async (original) => ({
  ...(await original<typeof PublicPages>()),
  loadProject: () => Promise.resolve({ kind: 'ok', data: PROJECT }),
  loadProof: () => Promise.resolve(null),
  cspNonce: () => Promise.resolve('n'),
  isDesktop: () => Promise.resolve(true),
}));
vi.mock('@/lib/site-features', () => ({
  readAppFeatures: () => Promise.resolve(null),
  siteFeatures: () =>
    Promise.resolve({ signIn: true, ...(follows ? { communityFollows: true } : {}) }),
}));
const { default: ProjectPage } = await import('./[slug]/work/[projectId]/page');
const html = async () =>
  renderToStaticMarkup(
    (await ProjectPage({
      params: Promise.resolve({
        slug: PROJECT.professional.slug,
        projectId: PROJECT.id,
      }),
    })) as ReactElement,
  );
beforeEach(() => {
  member = false;
  follows = false;
});

it('only a member gets the control, and only once', async () => {
  expect(await html()).not.toContain('Report this project');
  member = true;
  expect((await html()).match(/Report this project/g)).toHaveLength(1);
  // With PT-09 on, its own row under the title carries it.
  follows = true;
  expect(await html()).not.toContain('Report this project');
});
