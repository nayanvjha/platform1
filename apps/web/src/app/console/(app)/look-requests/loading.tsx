import { PageHeader } from '@/components/admin/PageHeader';
import { DataTable } from '@/components/ui/DataTable';
import { lookRequestColumns } from './columns';

/** Look requests loading: skeleton rows under the real header. */
export default function LookRequestsLoading() {
  return (
    <>
      <PageHeader eyebrow="Waiting on us" title="Look requests" />
      <DataTable
        caption="Look requests, loading"
        columns={lookRequestColumns(null)}
        rows={[]}
        rowKey={(r) => r.id}
        state="loading"
        empty={{ kind: 'cleared', title: '' }}
      />
    </>
  );
}
