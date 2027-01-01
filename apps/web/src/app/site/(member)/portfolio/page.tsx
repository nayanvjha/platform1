import type { Metadata } from 'next';
import { PortfolioPage } from '@/components/member/PortfolioPage';
import { readAppFeatures } from '@/lib/site-features';

export const metadata: Metadata = { title: { absolute: 'Portfolio | Tatva' } };

/** UX-08 FR-1: the professional's own portfolio, beside Leads in the member rail. */
export default async function MemberPortfolio() {
  const flags = (await readAppFeatures())?.flags;
  return <PortfolioPage consent={flags?.portfolio_consent?.state === 'on'} />;
}
