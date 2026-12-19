import type { Metadata } from 'next';
import { RequestsPage } from '@/components/portfolio-import/RequestsPage';

export const metadata: Metadata = { title: { absolute: 'Portfolio requests | Tatva' } };

/** HZ-04: the homeowner's portfolio requests (behind `portfolio_consent`, counsel wording pending). */
export default function MemberPortfolioRequests() {
  return <RequestsPage />;
}
