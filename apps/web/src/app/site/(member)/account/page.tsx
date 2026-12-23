import type { Metadata } from 'next';
import { MemberAccount } from '@/components/member/MemberAccount';
import { accessibilityOn } from '@/lib/accessibility-server';
import { readAppFeatures } from '@/lib/site-features';

export const metadata: Metadata = { title: { absolute: 'Account | Tatva' } };

/** G-03 and UX-08: the member's account and web sessions, in sections. */
export default async function MemberAccountPage() {
  const site = process.env.WEBSITE_URL?.replace(/\/+$/, '');
  const flags = await readAppFeatures();
  const on = (
    id:
      'mvx_portfolio_import' | 'portfolio_consent' | 'mvx_moderation_appeals' | 'mvx_rights_notice',
  ) => (flags?.flags[id]?.state ?? 'off') === 'on';
  return (
    <MemberAccount
      accessibility={await accessibilityOn()}
      privacyHref={site ? `${site}/legal#privacy` : null}
      portfolioImport={on('mvx_portfolio_import')}
      portfolioRequests={on('portfolio_consent')}
      decisions={on('mvx_moderation_appeals') || on('mvx_rights_notice')}
    />
  );
}
