import { PageHeader } from '@/components/admin/PageHeader';
import { DataTable } from '@/components/ui/DataTable';
import { moderationColumns } from './columns';

/** All cases, loading: skeleton rows under the real header. */
export default function ModerationLoading() {
  return (
    <>
      <PageHeader eyebrow="Waiting on us" title="All cases" />
      <DataTable
        caption="Cases, loading"
        columns={moderationColumns()}
        rows={[]}
        rowKey={(r) => r.id}
        state="loading"
        empty={{ kind: 'cleared', title: '' }}
      />
    </>
  );
}
