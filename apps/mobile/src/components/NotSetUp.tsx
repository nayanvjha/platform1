import type { FeatureNeed } from '@tatva/contracts';
import { catalogued } from '@/lib/t';
import { Banner } from './States';

/**
 * Spec 7.5 "Not set up yet" (D-EC-02, EC-003): a feature is ON but something outside the code is
 * missing. It sits where the result would be; the steps before it still work and still save. It
 * never holds an example or a made-up result, and no button in it pretends to fix the problem.
 */
export const NOT_SET_UP = catalogued({
  title: 'states.not_set_up.title',
  body: {
    ai_key: 'states.not_set_up.ai_key',
    rate_source: 'states.not_set_up.rate_source',
    vastu_source: 'states.not_set_up.vastu_source',
    row_rules: 'states.not_set_up.row_rules',
  },
});

export function NotSetUp({ need }: { need: FeatureNeed }) {
  return (
    <Banner
      tone="neutral"
      icon="status-not-started"
      title={NOT_SET_UP.title}
      message={NOT_SET_UP.body[need]}
    />
  );
}
