import { LOOK_WIDENED_LINE, type EnquiryLookInput, type LookResults } from '@tatva/contracts';
import Link from 'next/link';
import type { ReactNode } from 'react';
import styles from '@/app/site/professionals/professionals.module.css';
import { enquireHref } from '@/lib/enquiry-look';
import { DirectoryCards, type CardRow } from './DirectoryCards';

/** INT-03 FR-6: a consultation request that starts with this look (`mvx_consultation`). */
export function LookConsult({
  slug,
  name,
  look,
  concept,
}: {
  slug: string;
  name: string;
  look: EnquiryLookInput | null;
  /** AI-12 FR-9: the member's own Tatva AI picture, to go with the request. */
  concept?: string;
}) {
  return (
    <Link
      className={styles.more}
      href={enquireHref(slug, look, null, concept)}
      aria-label={`Request a consultation with ${name}`}
    >
      Request a consultation
    </Link>
  );
}

/** INT-03 on the web: what was applied, each card's recorded reasons, and an honest empty state. */
export function LookView({
  data,
  results,
  cityPicker,
  more,
  action,
  need,
}: {
  data: LookResults;
  results: LookResults['results'];
  cityPicker: ReactNode;
  more: ReactNode;
  action?: (card: CardRow) => ReactNode;
  /** FR-8: "Tell us what you need", shown only when nobody fits. */
  need?: ReactNode;
}) {
  const rows: CardRow[] = results.map((r) => ({ ...r.card, why: r.reasons }));
  return (
    <>
      {data.look_image ? (
        // eslint-disable-next-line @next/next/no-img-element -- short-lived public image address
        <img src={data.look_image.image.url} alt={data.look_image.image.alt} width={120} />
      ) : null}
      {data.applied.styles.length ? (
        <p className={styles.meta}>Styles: {data.applied.styles.map((s) => s.name).join(', ')}</p>
      ) : null}
      {cityPicker}
      {data.widened ? (
        <p role="status">
          {LOOK_WIDENED_LINE} Added: {data.widened.cities.map((c) => c.name).join(', ')}.
        </p>
      ) : null}
      {data.unmatched.includes('style') ? (
        <p>Nobody listed here has published work in this style yet.</p>
      ) : null}
      {data.unmatched.includes('budget_band') ? <p>Nobody here lists this budget yet.</p> : null}
      {rows.length === 0 ? (
        <>
          <p>No professionals to suggest for this look yet. Nothing is shown that does not fit.</p>
          {need}
        </>
      ) : (
        <>
          <details className={styles.ordering}>
            <summary>
              {rows.length} of {data.total}. How these are ordered
            </summary>
            <p>{data.sorted_by}</p>
          </details>
          <DirectoryCards list={rows} badges={new Map()} action={action} />
        </>
      )}
      {more}
    </>
  );
}
