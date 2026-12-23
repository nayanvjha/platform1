import { PageHeader } from '@/components/admin/PageHeader';
import { DataTable } from '@/components/ui/DataTable';
import { appealColumns } from './columns';

/** Appeals loading: skeleton rows under the real header. */
export default function AppealsLoading() {
  return (
    <>
      <PageHeader eyebrow="Waiting on us" title="Appeals" />
      <DataTable
        caption="Appeals, loading"
        columns={appealColumns(null)}
        rows={[]}
        rowKey={(r) => r.id}
        state="loading"
        empty={{ kind: 'cleared', title: '' }}
      />
    </>
  );
}
