import { MEMBER_SESSION_COOKIE } from '@tatva/contracts';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { MemberShortlist } from '@/components/directory/MemberShortlist';
import { signInHref } from '@/components/sharing/return-path';
import { readAppFeatures, siteFeatures } from '@/lib/site-features';
import styles from '../professionals.module.css';

export const metadata: Metadata = {
  title: { absolute: 'Your shortlist | Tatva' },
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

/** HZ-08 on the web: a project's shortlist and the comparison (404 while `mvx_shortlist` is off). */
export default async function ShortlistPage() {
  const [app, features] = await Promise.all([readAppFeatures(), siteFeatures()]);
  if (app?.flags.mvx_shortlist?.state !== 'on' || !features.projectSpine || !features.memberShell)
    notFound();
  if (!(await cookies()).get(MEMBER_SESSION_COOKIE))
    redirect(signInHref('/professionals/shortlist'));
  return (
    <section className={styles.page} aria-labelledby="shortlist-title">
      <h1 id="shortlist-title" className="t-title-1">
        Your shortlist
      </h1>
      <MemberShortlist consultation={features.consultation === true} />
    </section>
  );
}
