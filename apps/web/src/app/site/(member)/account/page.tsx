import type { Metadata } from 'next';
import { MemberAccount } from '@/components/member/MemberAccount';
import { accessibilityOn } from '@/lib/accessibility-server';
import { readAppFeatures } from '@/lib/site-features';
import { siteFeatures } from '@/lib/site-features';
import { proRegistrationWebOn } from '@/lib/web-features';

export const metadata: Metadata = { title: { absolute: 'Account | Tatva' } };

/** G-03 and UX-08: the member's account and web sessions, in sections. */
export default async function MemberAccountPage() {
  const site = process.env.WEBSITE_URL?.replace(/\/+$/, '');
  const flags = await readAppFeatures();
  const on = (
    id:
      | 'mvx_portfolio_import'
      | 'portfolio_consent'
      | 'mvx_moderation_appeals'
      | 'mvx_rights_notice'
      | 'mvx_onboarding_intent'
      | 'mvx_taste_onboarding'
      | 'mvx_ai_allowance',
  ) => (flags?.flags[id]?.state ?? 'off') === 'on';
  return (
    <MemberAccount
      accessibility={await accessibilityOn()}
      privacyHref={site ? `${site}/legal#privacy` : null}
      portfolioImport={on('mvx_portfolio_import')}
      portfolioRequests={on('portfolio_consent')}
      proRegistration={proRegistrationWebOn(
        flags?.flags.mvx_pro_registration_web?.state,
        process.env,
      )}
      interests={on('mvx_onboarding_intent')}
      taste={on('mvx_taste_onboarding')}
      aiRuns={on('mvx_ai_allowance')}
      jobs={(await siteFeatures()).quoteDocument === true}
      decisions={on('mvx_moderation_appeals') || on('mvx_rights_notice')}
    />
  );
}
