import { EvalTabs } from '@/components/admin/ai/eval/EvalTabs';
import { COMPARE_COPY } from '@/components/admin/ai/eval/ModelComparison';
import { PageHeader } from '@/components/admin/PageHeader';
import { DataTable } from '@/components/ui/DataTable';

/** Model comparison loading: skeleton rows under the real header and tabs. */
export default function ModelComparisonLoading() {
  return (
    <>
      <PageHeader eyebrow="Tatva AI eval" title={COMPARE_COPY.title} />
      <EvalTabs current="compare" />
      <DataTable
        caption="Model comparison, loading"
        columns={[
          'Candidate',
          'Result',
          'Pictures made',
          'Median rating',
          'Raters on each picture',
          'Median time',
          'Cost of a picture',
        ].map((label) => ({ key: label, label, render: () => null }))}
        rows={[]}
        rowKey={() => ''}
        state="loading"
        empty={{ kind: 'cleared', title: '' }}
      />
    </>
  );
}
