import { DECLARED_AI_COPY, type DeclaredAi } from '@tatva/contracts';
import { Icon } from '@tatva/icons/web';
import styles from './site.module.css';

/**
 * SMC-07 C (OD-15): what a picture's own file says about AI, with one line that says whose words they
 * are. Nothing is drawn when the file said nothing: that is not a claim that no AI was used.
 */
export function DeclaredAiLabel({ value }: { value: DeclaredAi | null | undefined }) {
  if (!value) return null;
  const copy = DECLARED_AI_COPY[value];
  return (
    <div className={styles.declaredAi} data-testid="declared-ai">
      <span className={styles.declaredAiName}>
        <Icon name="ai" size={16} /> {copy.label}
      </span>
      <span>{copy.hint}</span>
    </div>
  );
}
