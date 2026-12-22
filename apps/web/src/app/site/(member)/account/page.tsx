import type { Metadata } from 'next';
import { AccountPage } from '@/components/plan-studio/account/AccountPages';
import { accessibilityOn } from '@/lib/accessibility-server';
import { readAppFeatures } from '@/lib/site-features';

export const metadata: Metadata = { title: { absolute: 'Account | Tatva' } };

/** G-03: the member's account and web sessions (moved from `/studio/plan/account`). */
export default async function MemberAccount() {
  const flags = await readAppFeatures();
  const on = (id: 'mvx_portfolio_import' | 'portfolio_consent') =>
    (flags?.flags[id]?.state ?? 'off') === 'on';
  return (
    <AccountPage
      accessibility={await accessibilityOn()}
      portfolioImport={on('mvx_portfolio_import')}
      portfolioRequests={on('portfolio_consent')}
    />
  );
}
