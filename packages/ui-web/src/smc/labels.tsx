import { Icon } from '@tatva/icons/web';
import styles from './smc.module.css';

/**
 * SMC-17 label chips (doc 19 section 2 "Label chip"; P4 honest labels). Words always, the icon is
 * optional and decorative, colour is never the only cue. The kind comes from server fields only
 * (`provenanceKind`); a screen never decides a label from what a picture looks like.
 */
export type ProvenanceKind =
  'real_project' | 'tatva_ai' | 'provider_ai' | 'licensed' | 'catalogue_item' | 'sample';

/** The server fields a label is read from. */
export interface ProvenanceFields {
  made_with_ai: boolean;
  /** The named third-party provider when the picture was made by one; null for Tatva AI. */
  ai_provider?: string | null;
  source_kind: 'real_project' | 'licensed' | 'catalogue' | 'sample' | 'tatva_owned';
}

export function provenanceKind(f: ProvenanceFields): ProvenanceKind {
  if (f.made_with_ai) return f.ai_provider ? 'provider_ai' : 'tatva_ai';
  if (f.source_kind === 'sample') return 'sample';
  if (f.source_kind === 'catalogue') return 'catalogue_item';
  if (f.source_kind === 'licensed') return 'licensed';
  if (f.source_kind === 'real_project') return 'real_project';
  return 'licensed';
}

export function labelWords(kind: ProvenanceKind, provider?: string | null): string {
  switch (kind) {
    case 'real_project':
      return 'Real project';
    case 'tatva_ai':
      return 'Made with Tatva AI';
    case 'provider_ai':
      return `Made with ${provider ?? 'another provider'}`;
    case 'licensed':
      return 'Licensed';
    case 'catalogue_item':
      return 'Catalogue item';
    case 'sample':
      return 'Sample';
  }
}

/**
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
