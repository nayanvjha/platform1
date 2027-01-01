import { HONESTY_LABELS, type HonestyLabelKind } from '@tatva/contracts';
import { Icon, type IconName } from '@tatva/icons/web';
import styles from './states.module.css';

/**
 * UX-03 FR-4: the one honest label on the web (Tatva AI concept, estimate, measured, inferred,
 * verified). Icon plus text, never colour alone, never removable. The words come from the shared
 * catalogue in `@tatva/contracts`; the hint is the tooltip and the screen reader description.
 *
 * `line` replaces the visible words only (the dated `aiConceptLabelLine(date)`, or a look's
 * `LOOK_PICTURE_LABEL`). Pass only text built from the shared words in `@tatva/contracts`.
 */
export function HonestyLabel({ kind, line }: { kind: HonestyLabelKind; line?: string }) {
  const l = HONESTY_LABELS[kind];
  const text = line ?? l.text;
  return (
    <span className={styles.honesty} data-honesty-kind={kind} title={l.hint}>
      <Icon name={l.icon as IconName} size={16} />
      <span>{text}</span>
      <span className="visually-hidden">
        {text.endsWith('.') ? ' ' : '. '}
        {l.hint}
      </span>
    </span>
  );
}
