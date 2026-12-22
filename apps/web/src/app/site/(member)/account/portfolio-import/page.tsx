import type { Metadata } from 'next';
import { ImportPage } from '@/components/portfolio-import/ImportPage';

export const metadata: Metadata = { title: { absolute: 'Import a finished job | Tatva' } };

/** HZ-04: a professional imports a finished job into their portfolio (behind `mvx_portfolio_import`). */
export default function MemberPortfolioImport() {
  return <ImportPage />;
}
