import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { RightsNoticeForm } from '@/components/rights/RightsNoticeForm';
import { siteFeatures } from '@/lib/site-features';
import styles from './notice.module.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: { absolute: 'Send a rights notice | Tatva' },
  description:
    'If your photograph, drawing or text appears on Tatva without your permission, tell us.',
  robots: { index: false },
};

/**
 * PT-10 FR-5: `/rights/notice`, for a rights holder who is not a member. No sign-in. Exists only
 * while `mvx_rights_notice` is on; never on in production before counsel signs (CQ-05, CQ-07).
 */
export default async function RightsNoticePage() {
  if (!(await siteFeatures()).rightsNotice) notFound();
  return (
    <article className={styles.page}>
      <header className={styles.head}>
        <h1 className="t-display">Send a rights notice</h1>
        <p>
          If your photograph, drawing or text appears on Tatva without your permission, tell us
          here. You do not need an account. A person on our team reviews every notice, and the
          publisher can answer it.
        </p>
      </header>
      <RightsNoticeForm />
    </article>
  );
}
