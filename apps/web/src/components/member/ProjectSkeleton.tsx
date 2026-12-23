import styles from './projects.module.css';

/** The shape of a project's photo and name while they load. */
export function ProjectSkeleton({ label }: { label: string }) {
  return (
    <div role="status" className={styles.lead}>
      <span className="visually-hidden">{label}</span>
      <span className={`${styles.bone} ${styles.bonePhoto}`} aria-hidden="true" />
      <span className={`${styles.bone} ${styles.boneLine}`} aria-hidden="true" />
    </div>
  );
}
