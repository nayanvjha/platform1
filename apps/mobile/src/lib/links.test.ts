import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type * as Links from './links';

// Phone walk 29 Dec 2026: the web app answers 404 for /legal, /help/sign-in and /trust; Tatva's website serves them.
const load = (env: Record<string, string>): typeof Links => {
  const before = { ...process.env };
  Object.assign(process.env, { EXPO_PUBLIC_SITE_URL: '', EXPO_PUBLIC_PUBLIC_WEB_URL: '' }, env);
  let links!: typeof Links;
  jest.isolateModules(() => {
    links = jest.requireActual<typeof Links>('./links');
  });
  process.env = before;
  return links;
};

const PAGES = [
  '/legal/terms',
  '/legal/privacy',
  '/legal/grievance',
  '/help',
  '/help/sign-in',
  '/trust',
];

it.each([
  ['nothing set', {}],
  ['the web app set', { EXPO_PUBLIC_SITE_URL: 'https://app.example.test' }],
])('legal and help pages open Tatva’s website, with %s', (_, env) => {
  const { siteUrl, websiteUrl } = load(env);
  for (const p of PAGES) {
    expect(siteUrl(p)).toBe(`https://tatvaenvironment.com${p}`);
    expect(websiteUrl(p)).toBe(`https://tatvaenvironment.com${p}`);
  }
});

it('every other page stays on the web app, by either setting, and is off with neither', () => {
  const plan = '/studio/plan?plan=1';
  expect(load({ EXPO_PUBLIC_SITE_URL: 'https://app.example.test/' }).websiteUrl(plan)).toBe(
    `https://app.example.test${plan}`,
  );
  expect(load({ EXPO_PUBLIC_PUBLIC_WEB_URL: 'https://web.example.test' }).websiteUrl(plan)).toBe(
    `https://web.example.test${plan}`,
  );
  expect(load({}).websiteUrl(plan)).toBeNull();
  expect(load({}).websiteUrl('/helpful')).toBeNull();
});

// 2 Jan 2027: "Terms" and "Privacy notice" opened /terms and /privacy, which no site serves.
it('every website row of the Account page opens a page Tatva’s website serves', () => {
  const src = readFileSync(join(__dirname, '../app/(tabs)/account.tsx'), 'utf8');
  const paths = [...src.matchAll(/<ExternalRow\b[^>]*\bpath="([^"]+)"/g)].map((m) => m[1]);
  expect(paths).toHaveLength(src.split('<ExternalRow').length - 1);
  expect(paths).toEqual(expect.arrayContaining(['/help', '/legal/terms', '/legal/privacy']));
  for (const p of paths) expect(PAGES).toContain(p);
});
