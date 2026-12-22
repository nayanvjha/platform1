import { PageHeader } from '@/components/admin/PageHeader';
import { DataTable } from '@/components/ui/DataTable';
import { reviewColumns } from './columns';

/** Reviews loading: skeleton rows under the real header. */
export default function ReviewsLoading() {
  return (
    <>
      <PageHeader eyebrow="Waiting on us" title="Reviews" />
      <DataTable
        caption="Reviews to decide, loading"
        columns={reviewColumns(null)}
        rows={[]}
        rowKey={(r) => r.id}
        state="loading"
        empty={{ kind: 'cleared', title: '' }}
      />
    </>
  );
}
