import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PageState } from '@/components/admin/PageState';
import { requireStaff } from '@/lib/admin-session';
import { REGISTER_COPY } from '@/lib/professionals-register';
import { ProfessionalRecord } from './ProfessionalRecord';

export const metadata: Metadata = { title: 'Professional record' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One professional. Read in the browser after the access reason, as the Person record (ADM-25). */
export default async function ProfessionalRecordPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const me = await requireStaff();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  if (me.role === 'support') {
    return (
      <PageState
        eyebrow="Waiting on us"
        title={REGISTER_COPY.forbidden}
        action={{ href: '/', label: 'Back to Today' }}
        code="STAFF_ROLE_REQUIRED"
      >
        {REGISTER_COPY.forbiddenLine}
      </PageState>
    );
  }
  return <ProfessionalRecord key={id} id={id} />;
}
