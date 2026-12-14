import { Icon } from '@tatva/icons/web';
import { labelWords, type ProvenanceKind } from '@tatva/contracts';
import styles from './smc.module.css';

export {
  labelWords,
  provenanceKind,
  type ProvenanceFields,
  type ProvenanceKind,
} from '@tatva/contracts';

/**
 * SMC-17 label chips (doc 19 section 2 "Label chip"; P4 honest labels). Words always, the icon is
 * optional and decorative, colour is never the only cue. The kind comes from server fields only
 * (`provenanceKind`); a screen never decides a label from what a picture looks like.
 *
 * One label chip. "Sample" is staff-only: it renders nothing unless `staffView` is set, so a sample
 * never reaches a member through this component. `onExplain` opens the source and licence sheet
 * (S-27); without it the chip is static text.
 */
export function LabelChip({
  kind,
  provider,
  staffView = false,
  onExplain,
}: {
  kind: ProvenanceKind;
  provider?: string | null;
  staffView?: boolean;
  onExplain?: () => void;
}) {
  if (kind === 'sample' && !staffView) return null;
  const words = labelWords(kind, provider);
  const icon =
    kind === 'tatva_ai' || kind === 'provider_ai' ? (
      <Icon name="ai" size={16} aria-hidden="true" />
    ) : null;
  if (onExplain) {
    return (
      <button
        type="button"
        className={styles.label}
        data-kind={kind}
        onClick={onExplain}
        aria-label={`${words}. About this label`}
      >
        {icon}
        <span>{words}</span>
      </button>
    );
  }
  return (
    <span className={styles.label} data-kind={kind}>
      {icon}
      <span>{words}</span>
    </span>
  );
}

/** Match label for a product tag (SMC-08): exact or similar item, in words. */
export function MatchLabel({ match }: { match: 'exact' | 'similar' }) {
  return (
    <span className={styles.label} data-kind={`match-${match}`}>
      {match === 'exact' ? 'Exact item' : 'Similar item'}
    </span>
  );
}

/** Credit line from the server's credit field; nothing renders without one. */
export function CreditLine({ credit, href }: { credit: string | null | undefined; href?: string }) {
  if (!credit) return null;
  return (
    <p className={styles.credit}>
      {href ? (
        <a href={href} className={styles.creditLink}>
          {credit}
        </a>
      ) : (
        credit
      )}
    </p>
  );
}

/** "Because you saved a kitchen": a reason in words (SMC-24); the reason text comes from the ranker. */
export function ReasonChip({ reason }: { reason: string }) {
  return <span className={styles.reason}>{reason}</span>;
}
