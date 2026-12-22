import {
  AdminProfessionalStage,
  CategoryList,
  LocalityList,
  ProfileMinimumCode,
} from '@tatva/contracts';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/admin/PageHeader';
import { PageState } from '@/components/admin/PageState';
import { publicGet } from '@/lib/admin-api';
import { param } from '@/lib/admin-list';
import { requireStaff } from '@/lib/admin-session';
import { REGISTER_COPY } from '@/lib/professionals-register';
import { ProfessionalsView } from './ProfessionalsView';

export const metadata: Metadata = { title: 'Professionals' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const idOf = (v: string | undefined) => (v && UUID.test(v) ? v : undefined);

/**
 * The register of professionals. The stage, trade and area are in the URL; a name never is (10 C-5),
 * so the list is read in the browser with a POST body. Support has no verification access
 * (D-P7-39): the forbidden page, and nothing is requested.
 */
export default async function ProfessionalsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const me = await requireStaff();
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
  const sp = await searchParams;
  const missing = ProfileMinimumCode.safeParse(param(sp.missing));
  const stage = AdminProfessionalStage.safeParse(param(sp.stage));
  const [trades, areas] = await Promise.all([
    publicGet('/taxonomy/categories', CategoryList),
    publicGet('/locations', LocalityList),
  ]);
  return (
    <>
      <PageHeader eyebrow="Waiting on us" title={REGISTER_COPY.title} />
      <ProfessionalsView
        filters={{
          stage: stage.success ? stage.data : undefined,
          category: idOf(param(sp.category)),
          area: idOf(param(sp.area)),
          missing: missing.success ? missing.data : undefined,
        }}
        trades={(trades?.data ?? []).map((t) => ({ id: t.id, name: t.name }))}
        areas={(areas?.data ?? []).map((a) => ({ id: a.id, name: a.name }))}
      />
    </>
  );
}
