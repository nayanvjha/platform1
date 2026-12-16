import {
  AdminCanvasTemplateList,
  AdminStyleList,
  type AdminCanvasTemplate,
} from '@tatva/contracts';
import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/admin/PageHeader';
import { CATEGORY_LABEL } from '@/components/canvas/templates/template-model';
import { DataTable, loadFailed, type Column } from '@/components/ui/DataTable';
import { adminGet } from '@/lib/admin-api';
import { shortDate } from '@/lib/admin-list';
import { requireStaff, signInAgain } from '@/lib/admin-session';
import {
  STATUS_LABEL,
  TEMPLATE_COPY,
  templatePath,
  TEMPLATES_PATH,
} from '@/lib/template-admin-model';
import { CopyCanvas } from './TemplateActions';

export const metadata: Metadata = { title: TEMPLATE_COPY.title };

const COLUMNS: Column<AdminCanvasTemplate>[] = [
  {
    key: 'title',
    label: 'Template',
    wrap: true,
    render: (t) => <Link href={templatePath(t.id)}>{t.title}</Link>,
  },
  { key: 'kind', label: 'Kind', render: (t) => CATEGORY_LABEL[t.category] },
  {
    key: 'styles',
    label: 'Styles',
    wrap: true,
    render: (t) => t.styles.map((s) => s.name).join(', ') || 'None',
  },
  { key: 'places', label: 'Places', align: 'end', render: (t) => t.slot_count },
  {
    key: 'status',
    label: 'Status',
    wrap: true,
    render: (t) =>
      t.problems.length
        ? `${STATUS_LABEL[t.status]}. ${t.problems.length} to fix`
        : STATUS_LABEL[t.status],
  },
  { key: 'updated', label: 'Changed', render: (t) => shortDate(t.updated_at) },
];

/** SMC-02 (ADM-35): every board template, draft and published. Every staff role reads. */
export default async function TemplatesPage() {
  const me = await requireStaff();
  const [res, styles] = await Promise.all([
    adminGet('/canvas/templates', AdminCanvasTemplateList),
    adminGet('/taxonomy/styles', AdminStyleList),
  ]);
  if (!res.ok && res.status === 401) await signInAgain(res.ended ?? null);
  const rows = res.ok ? res.data.data : [];
  return (
    <>
      <PageHeader
        eyebrow="Platform / Studio"
        title={TEMPLATE_COPY.title}
        description={TEMPLATE_COPY.intro}
        actions={
          me.role === 'support' ? null : (
            <CopyCanvas
              options={styles.ok ? styles.data.data.filter((s) => s.status === 'active') : []}
            />
          )
        }
      />
      <DataTable
        caption={TEMPLATE_COPY.title}
        columns={COLUMNS}
        rows={rows}
        rowKey={(t) => t.id}
        state={res.ok ? 'ready' : 'error'}
        resultCount={
          res.ok ? `${rows.length} ${rows.length === 1 ? 'template' : 'templates'}` : null
        }
        empty={{
          kind: 'filtered',
          title: 'No templates yet.',
          line: 'Copy a canvas made by the author account to add the first one.',
        }}
        error={loadFailed("We couldn't load the templates.", TEMPLATES_PATH)}
      />
    </>
  );
}
