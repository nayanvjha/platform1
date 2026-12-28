import type { ReactElement } from 'react';
import { expect, it, vi } from 'vitest';

let sent: Record<string, string> = {};
vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers(sent)) }));
vi.mock('@/components/public/PublicShell', () => ({ PublicShell: () => null }));

import { AppFrame } from '@/components/AppFrame';
import { PublicShell } from '@/components/public/PublicShell';
import { shownInApp } from '@/lib/in-app';
import SiteLayout from './layout';

const BROWSER = 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Mobile Safari/537.36';
const frame = async (path: string, agent: string) => {
  sent = { 'x-tatva-path': path, 'user-agent': agent };
  return ((await SiteLayout({ children: 'Page' })) as ReactElement).type;
};

it('draws the page alone inside the phone app, and the site’s own frame anywhere else', async () => {
  expect(await frame('/studio/room/send', `${BROWSER} TatvaApp`)).toBe(AppFrame);
  expect(await frame('/studio/room/send', BROWSER)).toBe(PublicShell);
  expect(await frame('/ideas', `${BROWSER} TatvaApp`)).toBe(PublicShell);
});

it('knows a firm page and a sent room in the app too', async () => {
  sent = { 'x-tatva-path': '/firm', 'user-agent': `${BROWSER} TatvaApp` };
  expect(await shownInApp()).toBe(true);
  sent['x-tatva-path'] = '/messages/00000000-0000-4000-8000-0000000e1001/room';
  expect(await shownInApp()).toBe(true);
  sent['x-tatva-path'] = '/messages/00000000-0000-4000-8000-0000000e1001';
  expect(await shownInApp()).toBe(false);
});
