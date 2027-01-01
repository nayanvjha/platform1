import { PageState } from '@/components/admin/PageState';
import { EVAL_COPY } from './columns';

/** Support has no Tatva AI eval pages (the API refuses the reads as well). */
export function EvalForbidden() {
  return (
    <PageState
      eyebrow="Waiting on us"
      title={EVAL_COPY.forbidden}
      action={{ href: '/', label: 'Back to Today' }}
      code="STAFF_ROLE_REQUIRED"
    >
      {EVAL_COPY.forbiddenLine}
    </PageState>
  );
}
