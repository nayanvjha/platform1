import { FilterTabs } from '@/components/admin/FilterTabs';

export type EvalTab = 'runs' | 'compare' | 'matches';

/** AI-11: the three Tatva AI eval pages (blind runs, the model comparison, suggested products). */
export function EvalTabs({ current }: { current: EvalTab }) {
  return (
    <FilterTabs
      label="Tatva AI eval"
      current={current}
      wrap
      tabs={[
        { href: '/ai/eval', label: 'Eval runs', value: 'runs' },
        { href: '/ai/eval/compare', label: 'Model comparison', value: 'compare' },
        { href: '/ai/eval/matches', label: 'Suggested products', value: 'matches' },
      ]}
    />
  );
}
