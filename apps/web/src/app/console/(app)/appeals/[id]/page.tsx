import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireStaff } from '@/lib/admin-session';
import { AppealCase } from './AppealCase';

export const metadata: Metadata = { title: 'Appeal' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** PT-10 part 3: one appeal. Read in the browser after the access reason, so the read is audited with it. */
export default async function AppealPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireStaff();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  return <AppealCase key={id} appealId={id} role={me.role} />;
}
