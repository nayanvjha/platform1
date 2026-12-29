import type { IdeaDetail, ProfessionalProfile, ReviewSummary } from '@tatva/contracts';
import { profilePhotoOf, verifiedLine } from '@tatva/core';
import { Avatar } from '@tatva/ui-web/ui/Avatar';
import Link from 'next/link';
import { replyTime } from '@/components/consultation/consultation-copy';
import { ratingLine } from '@/lib/directory-filters';
import { WEB_IDEAS_COPY as C } from './IdeasGrid';
import styles from './ideas.module.css';

const AREAS_SHOWN = 3;

/**
 * PT-03 FR-4 on the web: who made this idea. The name and trade come with the idea; the checks, where
 * they work, the rating with its count and the reply time come from their public profile, and each is
 * left out when there is nothing true to say (no profile read, reviews off, no measured reply time).
 */
export function IdeaMaker({
  idea,
  profile,
  reviews,
}: {
  idea: Pick<IdeaDetail, 'professional' | 'category'>;
  profile: ProfessionalProfile | null;
  /** Null while reviews are off. */
  reviews: ReviewSummary | null;
}) {
  const { display_name: name, slug } = idea.professional;
  const areas = profile?.localities.map((l) => l.name) ?? [];
  const more = areas.length - AREAS_SHOWN;
  const facts = [
    profile && !profile.is_sample
      ? verifiedLine(profile.verification.checks, profile.verification.verified_at)
      : null,
    areas.length > 0
      ? `${C.worksIn} ${areas.slice(0, AREAS_SHOWN).join(', ')}${more > 0 ? ` +${more}` : ''}`
      : null,
    reviews ? ratingLine(reviews) : null,
    replyTime(profile?.first_reply_median_s ?? null),
  ].filter((f) => f !== null);
  return (
    <section className={styles.maker} aria-labelledby="idea-maker" data-testid="idea-maker">
      <div className={styles.makerWho}>
        <Avatar
          name={name}
          src={profile ? (profilePhotoOf(profile)?.url ?? null) : null}
          size={56}
          decorative
        />
        <div>
          <h2 id="idea-maker" className="t-title-3">
            {name}
          </h2>
          <p className={styles.muted}>
            {[profile?.business_name, profile?.primary_category.name ?? idea.category.name]
              .filter(Boolean)
              .join(', ')}
          </p>
        </div>
      </div>
      {facts.length > 0 ? (
        <ul className={styles.makerFacts}>
          {facts.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      ) : null}
      <Link href={`/professionals/${slug}`} className={styles.link}>
        {C.professional}
      </Link>
    </section>
  );
}
