import { AdminAiCredits } from '@tatva/contracts';
import type { Metadata } from 'next';
import { Budgets } from '@/components/admin/ai/Budgets';
import { PageHeader } from '@/components/admin/PageHeader';
import { PageState } from '@/components/admin/PageState';
import { adminGet } from '@/lib/admin-api';
import { requireStaff, signInAgain } from '@/lib/admin-session';

export const metadata: Metadata = { title: 'Tatva AI budgets' };
export const dynamic = 'force-dynamic';

/** What is left on each provider account, and what it went on (`GET /admin/ai/credits`). */
export default async function AiBudgetsPage() {
  const me = await requireStaff();
  if (me.role === 'support')
    return (
      <PageState
        eyebrow="Tatva AI and media"
        title="This page is for Ops"
        action={{ href: '/', label: 'Back to Today' }}
        code="STAFF_ROLE_REQUIRED"
      >
        Tatva AI budgets are an Ops view.
      </PageState>
    );
  const res = await adminGet('/ai/credits', AdminAiCredits);
  if (!res.ok && res.status === 401) await signInAgain(res.ended ?? null);
  if (!res.ok)
    return (
      <PageState
        eyebrow="Tatva AI and media"
        title="Tatva AI budgets could not be loaded"
        action={{ href: '/ai/budgets', label: 'Try again' }}
        code="LOAD_FAILED"
      >
        Try again in a minute.
      </PageState>
    );
  return (
    <>
      <PageHeader
        eyebrow="Tatva AI and media"
        title="Tatva AI budgets"
        description="Each budget is one sum until a date. Nothing is topped up or renewed. When it is used up, the built-in tools answer instead."
      />
      <Budgets c={res.data} />
    </>
  );
}
