import type { Metadata } from 'next';
import { PortfolioPage } from '@/components/member/PortfolioPage';

export const metadata: Metadata = { title: { absolute: 'Portfolio | Tatva' } };

/** UX-08 FR-1: the professional's own portfolio, beside Leads in the member rail. */
export default function MemberPortfolio() {
  return <PortfolioPage />;
}
