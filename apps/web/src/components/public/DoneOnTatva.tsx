import {
  PORTFOLIO_BUDGET_LABELS,
  PORTFOLIO_SCOPE_LABELS,
  type PortfolioProof,
} from '@tatva/contracts';
import styles from './done-on-tatva.module.css';

/**
 * HZ-04 on the web project page (HZ-07 FR-4): "Done on Tatva" with the year and the job facts, only
 * for a project imported from a handed-over or closed Tatva job. Nothing otherwise.
 */
export function DoneOnTatva({ proof }: { proof: PortfolioProof | null }) {
  if (!proof?.done_on_tatva) return null;
  const facts = [
    proof.area_sqft !== null ? `${proof.area_sqft.toLocaleString('en-IN')} sq ft` : null,
    proof.budget_band ? PORTFOLIO_BUDGET_LABELS[proof.budget_band] : null,
    ...proof.scope.map((s) => PORTFOLIO_SCOPE_LABELS[s]),
  ].filter((f): f is string => f !== null);
  return (
    <div className={styles.box} data-testid="done-on-tatva">
      <p className={styles.title}>Done on Tatva</p>
      <p className="t-small t-secondary">
        {proof.year !== null ? `Finished through Tatva in ${proof.year}` : 'Finished through Tatva'}
      </p>
      {facts.length > 0 ? <p className="t-small t-secondary">{facts.join(' · ')}</p> : null}
    </div>
  );
}
