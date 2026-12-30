import { ReportHere } from '@/components/community/ReportHere';
import {
  CLAIM_SELF_DECLARED,
  CLAIM_VERIFIED_PREFIX,
  PRO_BUDGET_BAND_LABEL,
  type PublicClaims,
  priceBandText,
  PROFILE_PAGE_REVIEWS_SHOWN,
  PROFILE_SELF_DECLARED,
  RATING_WORDS,
  REVIEW_ANSWER_LABELS,
  type ProfessionalPage,
  type ProfessionalReviewPage,
  type PublicReview,
  type ReviewAnswers,
  type ReviewSummary,
} from '@tatva/contracts';
import { istDay } from '@tatva/core';
import { replyTime } from '@/components/consultation/consultation-copy';
import { LANGUAGES } from '@/lib/pro-registration';
import styles from './profile-v2.module.css';
import shared from './public.module.css';

/**
 * HZ-07, the profile page v2 on the web (FR-1, FR-2, FR-5). Server components only: the page reads
 * without script. Each section draws nothing when it has nothing to show, never "No data".
 */
export const PROFILE_V2_COPY = {
  newOnTatva: 'New on Tatva',
  count: (n: number) => (n === 1 ? '1 review' : `${n} reviews`),
  bandsTitle: 'Budget and languages',
  bands: 'Project sizes',
  languages: 'Languages',
  styles: 'Styles',
  remote: 'Video consultation available',
  travel: (km: number) => `Travels up to ${km} km`,
  pincodes: (n: number) => (n === 1 ? 'Also covers 1 pincode' : `Also covers ${n} pincodes`),
  reviewsTitle: 'Reviews',
  answersTitle: 'What homeowners ticked',
  verifiedJob: 'Verified job',
  reply: 'Reply from the professional',
  seeAll: (n: number) => `See all ${n} reviews`,
  moreInApp: (n: number) => `${n} more in the Tatva app`,
  reportTitle: 'Report and help',
  report: 'Report this profile in the Tatva app',
  help: 'Help',
} as const;

/** FR-2: the count always beside the rating; below the minimum, "New on Tatva" with the count. */
export function ratingLine(summary: ReviewSummary): string {
  return summary.rating_avg !== null
    ? `${summary.rating_avg.toFixed(1)} of 5 (${PROFILE_V2_COPY.count(summary.review_count)})`
    : `${PROFILE_V2_COPY.newOnTatva} · ${PROFILE_V2_COPY.count(summary.review_count)}`;
}

const languageLabel = (code: string) => LANGUAGES.find((l) => l.id === code)?.label ?? code;

/**
 * The header facts under the identity block (FR-2): rating with count, the measured reply time (only
 * from 10 or more first replies, else the server sends none) and the self-declared price band.
 */
export function HeaderFacts({
  summary,
  page,
  firstReplyMedianS = null,
}: {
  summary: ReviewSummary | null;
  page: ProfessionalPage | null;
  firstReplyMedianS?: number | null;
}) {
  const band = page ? priceBandText(page.budget_bands) : null;
  const replies = replyTime(firstReplyMedianS);
  if (!summary && !band && !replies) return null;
  return (
    <div className={styles.headerFacts} data-testid="profile-header-facts">
      {summary ? (
        <a href="#reviews-title" className={`t-body ${styles.rating}`}>
          {ratingLine(summary)}
        </a>
      ) : null}
      {replies ? <p className="t-body">{replies}</p> : null}
      {band ? (
        <p className="t-body">
          {band}
          <span className={`t-caption ${shared.tertiary}`}> · {PROFILE_SELF_DECLARED}</span>
        </p>
      ) : null}
    </div>
  );
}

function TagRow({ label, items }: { label: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div className={styles.group}>
      <h3 className="t-small t-secondary">{label}</h3>
      <ul className={shared.tags}>
        {items.map((i) => (
          <li key={i} className={shared.tag}>
            {i}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** FR-1 "budget bands and languages": the HZ-01 facts, labelled self-declared (P8). */
export function BandsSection({ page }: { page: ProfessionalPage | null }) {
  if (!page) return null;
  const notes = [
    page.remote_ok ? PROFILE_V2_COPY.remote : null,
    page.travel_limit_km !== null ? PROFILE_V2_COPY.travel(page.travel_limit_km) : null,
    page.pincodes.length > 0 ? PROFILE_V2_COPY.pincodes(page.pincodes.length) : null,
  ].filter((n): n is string => n !== null);
  if (
    page.budget_bands.length === 0 &&
    page.languages.length === 0 &&
    page.styles.length === 0 &&
    notes.length === 0
  )
    return null;
  return (
    <section className={shared.section} aria-labelledby="bands-title" data-section="bands">
      <h2 id="bands-title" className="t-title-2">
        {PROFILE_V2_COPY.bandsTitle}
      </h2>
      <TagRow
        label={PROFILE_V2_COPY.bands}
        items={page.budget_bands.map((b) => PRO_BUDGET_BAND_LABEL[b])}
      />
      <TagRow label={PROFILE_V2_COPY.languages} items={page.languages.map(languageLabel)} />
      <TagRow label={PROFILE_V2_COPY.styles} items={page.styles.map((s) => s.name)} />
      {notes.map((n) => (
        <p key={n} className="t-body">
          {n}
        </p>
      ))}
      <p className={`t-caption ${shared.tertiary}`}>{PROFILE_SELF_DECLARED}</p>
    </section>
  );
}

function Stars({ value }: { value: number }) {
  return (
    <span
      className={styles.stars}
      role="img"
      aria-label={`${value} of 5, ${RATING_WORDS[value as 1]}`}
    >
      <span aria-hidden="true">{'★'.repeat(value)}</span>
      <span aria-hidden="true" className={styles.starsOff}>
        {'☆'.repeat(5 - value)}
      </span>
    </span>
  );
}

/** HZ-05 FR-2: the three tick answers, only ever as counts, never against one homeowner's review. */
function AnswerCounts({ counts }: { counts: ReviewSummary['answer_counts'] }) {
  const ticked = (Object.keys(REVIEW_ANSWER_LABELS) as (keyof ReviewAnswers)[]).filter(
    (k) => counts[k] > 0,
  );
  if (ticked.length === 0) return null;
  return (
    <div className={styles.answers}>
      <h3 className="t-small t-secondary">{PROFILE_V2_COPY.answersTitle}</h3>
      <ul className={shared.tags}>
        {ticked.map((k) => (
          <li key={k} className={shared.tag}>
            <span className={shared.num}>{`${REVIEW_ANSWER_LABELS[k]}: ${counts[k]}`}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ReviewItem({ r, canReport }: { r: PublicReview; canReport: boolean }) {
  return (
    <li className={styles.review}>
      <Stars value={r.rating} />
      {r.title ? <p className={shared.checkTitle}>{r.title}</p> : null}
      <p className="t-body">{r.body}</p>
      <p className={`t-caption ${shared.tertiary}`}>
        {[r.author_label, r.city, istDay(r.created_at), PROFILE_V2_COPY.verifiedJob]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {r.reply ? (
        <div className={styles.reply}>
          <p className="t-small t-secondary">{PROFILE_V2_COPY.reply}</p>
          <p className="t-body">{r.reply.body}</p>
        </div>
      ) : null}
      {/* Nobody to block: a review shows a label, not a person the reader can name. */}
      {canReport ? <ReportHere target={{ type: 'review', id: r.id }} /> : null}
    </li>
  );
}

/**
 * HZ-05 on the web (FR-5): the summary with the count beside the rating, bars with their counts in
 * text, the first 3 reviews and "See all" (no script: a disclosure with the rest of the first page).
 */
export function ReviewsSection({
  reviews,
  canReport = false,
}: {
  reviews: ProfessionalReviewPage | null;
  /** A signed-in member: each review can be reported (PT-10). */
  canReport?: boolean;
}) {
  if (!reviews) return null;
  const { summary, data } = reviews;
  const first = data.slice(0, PROFILE_PAGE_REVIEWS_SHOWN);
  const rest = data.slice(PROFILE_PAGE_REVIEWS_SHOWN);
  const beyond = summary.review_count - data.length;
  return (
    <section className={shared.section} aria-labelledby="reviews-title" data-section="reviews">
      <h2 id="reviews-title" className="t-title-2">
        {PROFILE_V2_COPY.reviewsTitle}
      </h2>
      <p className="t-title-3">{ratingLine(summary)}</p>
      {summary.review_count > 0 ? (
        <ul className={styles.bars} aria-label="Ratings by stars">
          {([5, 4, 3, 2, 1] as const).map((n) => {
            const c = summary.distribution[String(n) as '5'];
            const pct = summary.review_count ? Math.round((c / summary.review_count) * 100) : 0;
            return (
              <li key={n} className={styles.bar}>
                <span className="t-small">{n === 1 ? '1 star' : `${n} stars`}</span>
                <span className={styles.track} aria-hidden="true">
                  <span className={styles.fill} style={{ width: `${pct}%` }} />
                </span>
                <span className={`t-small ${shared.num}`}>{c}</span>
              </li>
            );
          })}
        </ul>
      ) : null}
      <AnswerCounts counts={summary.answer_counts} />
      {first.length > 0 ? (
        <ul className={styles.reviews}>
          {first.map((r) => (
            <ReviewItem key={r.id} r={r} canReport={canReport} />
          ))}
        </ul>
      ) : null}
      {rest.length > 0 ? (
        <details className={styles.more}>
          <summary className="t-body">{PROFILE_V2_COPY.seeAll(summary.review_count)}</summary>
          <ul className={styles.reviews}>
            {rest.map((r) => (
              <ReviewItem key={r.id} r={r} canReport={canReport} />
            ))}
          </ul>
          {beyond > 0 ? (
            <p className="t-small t-secondary">{PROFILE_V2_COPY.moreInApp(beyond)}</p>
          ) : null}
        </details>
      ) : null}
    </section>
  );
}

/**
 * FR-1's last section: report and help, one tap each. A signed-in member reports or blocks right here
 * (PT-10); a visitor is still sent to the app.
 */
export function ReportAndHelp({
  appHref,
  person = null,
}: {
  appHref: string;
  person?: { id: string; name: string } | null;
}) {
  return (
    <section className={shared.section} aria-labelledby="report-title" data-section="report">
      <h2 id="report-title" className="t-title-2">
        {PROFILE_V2_COPY.reportTitle}
      </h2>
      <ul className={styles.links}>
        <li>
          {person ? (
            <ReportHere
              target={{ type: 'user', professional_id: person.id }}
              block={{ professional_id: person.id }}
              name={person.name}
              leaveTo="/professionals"
            />
          ) : (
            <a href={appHref} className="t-body">
              {PROFILE_V2_COPY.report}
            </a>
          )}
        </li>
        <li>
          <a href="/help" className="t-body">
            {PROFILE_V2_COPY.help}
          </a>
        </li>
      </ul>
    </section>
  );
}

/**
 * HZ-07 FR-1 "Checked by Tatva" claims (HZ-03 part 2): verified claims with the day staff checked
 * them, then the self-declared ones in smaller type and labelled so. Nothing when there is none.
 */
export function ClaimsSection({ claims }: { claims: PublicClaims | null }) {
  if (!claims || (claims.verified.length === 0 && claims.self_declared.length === 0)) return null;
  return (
    <section className={shared.section} aria-labelledby="claims-title" data-section="claims">
      {/* Only a verified claim may stand under "Checked by Tatva". */}
      <h2 id="claims-title" className="t-title-2">
        {claims.verified.length > 0 ? 'Checked by Tatva' : 'Self-declared details'}
      </h2>
      {claims.verified.length > 0 ? (
        <ul>
          {claims.verified.map((c) => (
            <li key={`${c.kind}:${c.label}`}>
              <p className="t-body">{c.label}</p>
              <p className={`t-caption ${shared.tertiary}`}>
                {c.decided_on
                  ? `${CLAIM_VERIFIED_PREFIX} ${istDay(c.decided_on)}`
                  : 'Checked by Tatva staff'}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
      {claims.self_declared.length > 0 ? (
        <>
          <ul>
            {claims.self_declared.map((c) => (
              <li key={`${c.kind}:${c.label}`} className="t-small t-secondary">
                {c.label}
              </li>
            ))}
          </ul>
          <p className={`t-caption ${shared.tertiary}`}>{CLAIM_SELF_DECLARED}</p>
        </>
      ) : null}
    </section>
  );
}
