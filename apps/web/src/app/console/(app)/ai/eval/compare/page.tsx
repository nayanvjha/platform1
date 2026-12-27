import { AdminEvalComparison } from '@tatva/contracts';
import type { Metadata } from 'next';
import { EvalTabs } from '@/components/admin/ai/eval/EvalTabs';
import { COMPARE_COPY, ModelComparison } from '@/components/admin/ai/eval/ModelComparison';
import { PageHeader } from '@/components/admin/PageHeader';
import { PageState } from '@/components/admin/PageState';
import { adminGet } from '@/lib/admin-api';
import { requireStaff, signInAgain } from '@/lib/admin-session';
import { EvalForbidden } from '../EvalForbidden';

export const metadata: Metadata = { title: 'Model comparison' };

/**
 * AI-11 (FR-5, section 6): `GET /admin/ai/eval-runs/comparison`. The API hides the models of a round
 * from a rater who has not finished it, so nothing here can unblind them. Ops and Super admin only.
 */
export default async function ModelComparisonPage() {
  const me = await requireStaff();
  if (me.role === 'support') return <EvalForbidden />;
  const res = await adminGet('/ai/eval-runs/comparison', AdminEvalComparison);
  if (!res.ok && res.status === 401) await signInAgain(res.ended ?? null);
  return (
    <>
      <PageHeader eyebrow="Tatva AI eval" title={COMPARE_COPY.title} />
      <EvalTabs current="compare" />
      {res.ok ? (
        <ModelComparison data={res.data} />
      ) : (
        <PageState
          eyebrow="Tatva AI eval"
          title={COMPARE_COPY.failed}
          action={{ href: '/ai/eval/compare', label: 'Try again' }}
          code="LOAD_FAILED"
        >
          Reload the page to try again.
        </PageState>
      )}
    </>
  );
}
