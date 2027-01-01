// @vitest-environment jsdom
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { SAMPLE_PROFILE } from '@/components/public/samples';

/** HZ-07 section 6: a keyboard reaches the profile's actions first, by a link that lands on them. */
let desktop = false;
vi.mock('@/lib/public-pages', () => ({
  cspNonce: () => Promise.resolve(undefined),
  isDesktop: () => Promise.resolve(desktop),
  loadProfile: () => Promise.resolve({ kind: 'ok', data: SAMPLE_PROFILE }),
  loadProfilePage: () => Promise.resolve(null),
  loadReviews: () => Promise.resolve(null),
  loadClaims: () => Promise.resolve(null),
  loadExtras: () => Promise.resolve(null),
  loadBadges: () => Promise.resolve([]),
}));
vi.mock('@/lib/site-features', () => ({
  siteFeatures: () => Promise.resolve({ consultation: true }),
  readAppFeatures: () => Promise.resolve({ flags: {} }),
}));
vi.mock('@/lib/signed-in', () => ({ signedIn: () => Promise.resolve(false) }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: () => undefined }) }));
vi.mock('next/navigation', () => ({ notFound: vi.fn(), permanentRedirect: vi.fn() }));
const { default: ProfilePage } = await import('./[slug]/page');

const page = async () => {
  const box = document.createElement('div');
  box.innerHTML = renderToStaticMarkup(
    (await ProfilePage({ params: Promise.resolve({ slug: 'sample-studio' }) })) as ReactElement,
  );
  return box;
};

it('the first links go to the actions, and each lands on something that takes the focus', async () => {
  desktop = false;
  const box = await page();
  const skips = [...box.querySelectorAll('a.skip-link')];
  expect([...box.querySelectorAll('a')].slice(0, 2)).toEqual(skips);
  expect(skips.map((a) => a.getAttribute('href'))).toEqual(['#profile-actions', '#open-in-app']);
  for (const a of skips) {
    expect(a.textContent).toBe('Skip to contact options');
    const target = box.querySelector(a.getAttribute('href')!)!;
    expect(target.getAttribute('tabindex')).toBe('-1');
    expect(target.querySelector('a, button')).not.toBeNull();
  }
  expect(box.querySelector('#profile-actions')!.textContent).toContain('Request a consultation');
});

it('a computer has no fixed bar, so no link to one', async () => {
  desktop = true;
  const box = await page();
  expect(box.querySelector('a[href="#open-in-app"]')).toBeNull();
  expect(box.querySelector('a[href="#profile-actions"]')).not.toBeNull();
});
