import { EvalTabs } from '@/components/admin/ai/eval/EvalTabs';
import { MATCH_COPY } from '@/components/admin/ai/eval/quality-copy';
import { PageHeader } from '@/components/admin/PageHeader';

/** Suggested products loading: its own header and tab, not those of the eval runs above it. */
export default function SuggestedProductsLoading() {
  return (
    <>
      <PageHeader eyebrow="Tatva AI eval" title={MATCH_COPY.title} description={MATCH_COPY.intro} />
      <EvalTabs current="matches" />
      <p className="t-body" role="status">
        {MATCH_COPY.loading}
      </p>
    </>
  );
}
