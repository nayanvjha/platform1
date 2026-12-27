import type { Metadata } from 'next';
import { EvalTabs } from '@/components/admin/ai/eval/EvalTabs';
import { MatchReview } from '@/components/admin/ai/eval/MatchReview';
import { MATCH_COPY } from '@/components/admin/ai/eval/quality-copy';
import { PageHeader } from '@/components/admin/PageHeader';
import { requireStaff } from '@/lib/admin-session';
import { EvalForbidden } from '../EvalForbidden';

export const metadata: Metadata = { title: 'Suggested products' };

/** AI-09 (FR-10, AC-5): staff review of the products Shop the look suggested. Ops and Super admin. */
export default async function SuggestedProductsPage() {
  const me = await requireStaff();
  if (me.role === 'support') return <EvalForbidden />;
  return (
    <>
      <PageHeader eyebrow="Tatva AI eval" title={MATCH_COPY.title} description={MATCH_COPY.intro} />
      <EvalTabs current="matches" />
      <MatchReview />
    </>
  );
}
