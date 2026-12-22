import type { JourneyStep } from '@tatva/contracts';
import { Icon } from '@tatva/icons/web';
import styles from './projects.module.css';

/**
 * The project's stages from its own records (`stagesOf`), as on the phone. A stage with something
 * in it has a tick and says what; the others say "Not started". No percentage and no guess at a
 * "current" stage. Fewer than three known stages: nothing is drawn.
 */
export function ProjectStages({ steps }: { steps: JourneyStep[] }) {
  if (steps.length === 0) return null;
  return (
    <ol className={styles.stages} aria-label="Project stages" data-testid="project-stages">
      {steps.map((s) => {
        const begun = s.counts.length > 0;
        return (
          <li key={s.key} className={styles.stage} data-begun={begun}>
            <span className={styles.stageName}>
              {begun ? (
                <span aria-hidden="true">
                  <Icon name="check" size={16} />
                </span>
              ) : null}
              {s.title}
            </span>
            <span className={styles.stageCount}>
              {begun ? s.counts.map((c) => c.label).join(', ') : 'Not started'}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
