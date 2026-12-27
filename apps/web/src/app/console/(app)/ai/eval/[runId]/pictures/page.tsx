import type { Metadata } from 'next';
import { EvalPictureReview } from '@/components/admin/ai/eval/EvalPictureReview';
import { PICTURE_COPY } from '@/components/admin/ai/eval/quality-copy';
import { PageHeader } from '@/components/admin/PageHeader';
import { PageState } from '@/components/admin/PageState';
import { ButtonLink } from '@/components/ui/Button';
import { requireStaff } from '@/lib/admin-session';
import { EvalForbidden } from '../../EvalForbidden';

export const metadata: Metadata = { title: 'Rate pictures' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * AI-11 (FR-4): the pictures of one round, rated one by one. Browser calls only, so each picture's
 * signed link is fresh; no model or provider name is in any of them.
 */
export default async function EvalPicturesPage({ params }: { params: Promise<{ runId: string }> }) {
  const me = await requireStaff();
  if (me.role === 'support') return <EvalForbidden />;
  const { runId } = await params;
  if (!UUID.test(runId)) {
    return (
      <PageState
        eyebrow="Tatva AI eval"
        title="This eval run was not found"
        action={{ href: '/ai/eval', label: 'Back to Tatva AI eval' }}
        code="NOT_FOUND"
      >
        Check the link, or open the run from the Tatva AI eval list.
      </PageState>
    );
  }
  return (
    <>
      <PageHeader eyebrow="Tatva AI eval" title={PICTURE_COPY.title} />
      <EvalPictureReview runId={runId} />
      <div>
        <ButtonLink href="/ai/eval/compare" size="sm" variant="secondary">
          Back to the model comparison
        </ButtonLink>
      </div>
    </>
  );
}
