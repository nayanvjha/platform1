import type { VerifiedPrice } from '@tatva/contracts';
import { bandWords, verifiedPriceWords, type BudgetBandView } from './format';
import styles from './smc.module.css';

/**
 * SMC-17 price chip (doc 22: a price reaches a homeowner only when verified). It accepts only a
 * `VerifiedPrice` built by the server (SMC-08 rule), never a raw number. With no verified price it
 * says so in words and offers the enquiry instead.
 */
export function PriceChip({
  price,
  onEnquire,
}: {
  price: VerifiedPrice | null;
  onEnquire?: () => void;
}) {
  if (!price) {
    return onEnquire ? (
      <button type="button" className={styles.priceAsk} onClick={onEnquire}>
        Ask the supplier for a price
      </button>
    ) : (
      <span className={styles.priceAsk}>Ask the supplier for a price</span>
    );
  }
  const words = verifiedPriceWords(price);
  return (
    <span className={styles.price} data-city={price.city}>
      {words}
    </span>
  );
}

/**
 * Budget band chip (doc 19 section 2; SMC-10 owns the band). Shown only when every item is traced:
 * then "Estimate ... as of ...", with the basis line as its description. Pending and hidden say so
 * in words; a number never appears without the word "Estimate".
 */
export function BudgetBandChip({ band }: { band: BudgetBandView }) {
  const scope = band.scope === 'room' ? 'room' : 'board';
  if (band.state === 'pending') {
    return (
      <span className={styles.band} data-state="pending" role="status">
        Working out the {scope} estimate
      </span>
    );
  }
  if (band.state === 'hidden') {
    return (
      <span className={styles.band} data-state="hidden">
        No {scope} estimate yet: {band.reason}
      </span>
    );
  }
  return (
    <span className={styles.band} data-state="shown" title={band.basis}>
      <span>{bandWords(band)}</span>
      <span className="visually-hidden">. {band.basis}</span>
    </span>
  );
}
