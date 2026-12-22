'use client';

import type { SpineProject } from '@tatva/contracts';
import { ImageFrame } from '@tatva/ui-web';
import { coverImageSrc } from '@/lib/project-spine';
import styles from './projects.module.css';

/**
 * A project's own cover photo, or the first letter of its name while it has none. Never a stand-in
 * picture of someone else's home. Decorative: the name is always written beside it.
 */
export function ProjectCover({
  project,
  sizes,
  priority = false,
}: {
  project: Pick<SpineProject, 'id' | 'name' | 'cover_file_id'>;
  sizes: string;
  priority?: boolean;
}) {
  const letter = (
    <span className={styles.letter}>{[...project.name.trim()][0]?.toLocaleUpperCase() ?? ''}</span>
  );
  if (!project.cover_file_id)
    return (
      <span className={styles.blank} aria-hidden="true">
        {letter}
      </span>
    );
  return (
    <ImageFrame
      className={styles.cover}
      src={coverImageSrc(project.id, 'display')}
      srcSet={`${coverImageSrc(project.id, 'thumb')} 640w, ${coverImageSrc(project.id, 'display')} 2048w`}
      sizes={sizes}
      alt=""
      ratio="landscape"
      priority={priority}
      missingIcon={letter}
    />
  );
}
