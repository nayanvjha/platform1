import type { HomeStory } from '@tatva/contracts';
import { ROOM_LABEL } from '@tatva/core';
import Link from 'next/link';
import { SiteImage } from '@/components/images/SiteImage';
import { SIZES } from '@/components/images/site-image';
import { cityWords } from '@/lib/community-homes';
import { projectPath } from '@/lib/seo';
import styles from './community.module.css';
import { HOMES } from './homes-copy';

/** PT-09 FR-2: one home as a story: its cover, title, place and professional. */
export function HomeStoryCard({ story, fresh = false }: { story: HomeStory; fresh?: boolean }) {
  const place = [story.area?.name, story.city_slug ? cityWords(story.city_slug) : null]
    .filter(Boolean)
    .join(', ');
  return (
    <Link
      href={projectPath(story.professional.slug, story.project_id)}
      className={styles.card}
      data-testid="home-story"
    >
      <SiteImage
        fileId={story.cover.file_id}
        alt={story.cover.alt}
        ratio="landscape"
        sizes={SIZES.third}
      />
      {fresh ? <span className={styles.new}>{HOMES.new}</span> : null}
      <span className={`t-title-3 ${styles.cardTitle}`}>{story.title}</span>
      <span className={styles.muted}>
        {[
          story.room_type ? ROOM_LABEL[story.room_type] : null,
          place || null,
          `${story.photo_count} ${story.photo_count === 1 ? 'photo' : 'photos'}`,
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
      <span className={styles.muted}>
        {[
          HOMES.by(story.professional.display_name),
          story.professional.is_sample ? HOMES.sample : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </span>
    </Link>
  );
}
