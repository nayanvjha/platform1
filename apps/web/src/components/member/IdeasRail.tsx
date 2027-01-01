import { HOME } from '@tatva/contracts/copy/home';
import Link from 'next/link';
import { memberOrderOn, readFeed, readMemberFeed } from '@/lib/web-ideas';
import styles from './projects.module.css';

/** UX-04 FR-1: at most eight; the rest are one press away in the feed. */
const MAX = 8;

/**
 * UX-08 FR-4: "Saved for you", the last part of the homeowner Home: the first ideas of the member's
 * own feed, in the order the Ideas page gives them (their taste decides while the feed is
 * personalised, PT-02). With nothing to show, or a failed read, it is left out and Home still works.
 */
export async function IdeasRail() {
  const res = (await memberOrderOn()) ? await readMemberFeed() : await readFeed({});
  const ideas = res.kind === 'ok' ? res.data.data.slice(0, MAX) : [];
  if (ideas.length === 0) return null;
  return (
    <section className={styles.section} aria-labelledby="ideas-rail-title" data-testid="ideas-rail">
      <div className={styles.railHead}>
        <h2 id="ideas-rail-title" className="t-title-2">
          {HOME['home.blocks.ideas'].en}
        </h2>
        <Link href="/ideas" className={styles.back} aria-label="See all ideas">
          {HOME['home.blocks.see_all'].en}
        </Link>
      </div>
      <p className={styles.muted}>{HOME['home.blocks.ideas_sub'].en}</p>
      <ul className={styles.rail}>
        {ideas.map((i) => (
          <li key={i.id}>
            <Link
              href={`/ideas/${encodeURIComponent(i.id)}`}
              prefetch={false}
              className={`${styles.link} ${styles.small}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- immutable public image route */}
              <img
                src={i.image.w400 ?? i.image.display}
                alt={i.image.alt}
                loading="lazy"
                className={styles.railImage}
              />
              <span className={styles.words}>
                <span className={styles.name}>{i.project_title}</span>
                <span className={styles.muted}>
                  {[i.professional.display_name, i.source?.label, i.is_sample && 'Sample']
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
