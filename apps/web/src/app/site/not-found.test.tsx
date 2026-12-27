import { isValidElement, type ReactElement } from 'react';
import { expect, it, vi } from 'vitest';

let path = '/';
vi.mock('next/headers', () => ({
  headers: () => Promise.resolve(new Headers({ 'x-tatva-path': path })),
}));
vi.mock('@/components/public/PublicShell', () => ({ PublicShell: () => null }));

import { PublicShell } from '@/components/public/PublicShell';
import { NotAvailable } from '@/components/states/NotAvailable';
import SiteNotFound from './not-found';

async function at(to: string) {
  path = to;
  const el = await SiteNotFound();
  expect(isValidElement(el)).toBe(true);
  return el as ReactElement;
}

it('a missing page under a member address brings the public frame, as no layout draws one', async () => {
  expect((await at('/pro/no-such-page')).type).toBe(PublicShell);
});

it('a missing public page is framed by the layout, once', async () => {
  expect((await at('/ideas/no-such-idea')).type).toBe(NotAvailable);
});
