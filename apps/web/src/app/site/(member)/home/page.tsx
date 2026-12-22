import { Icon } from '@tatva/icons/web';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { HomeToday } from '@/components/member/HomeToday';
import { SiteNavLink } from '@/components/public/SiteNavLink';
import { memberRole } from '@/lib/member-server';
import { siteFeatures } from '@/lib/site-features';
import { homeChoices } from '@/lib/site-nav';
import styles from '../../home.module.css';

export const metadata: Metadata = { title: { absolute: 'Home | Tatva' } };

/**
 * G-03 and UX-08: member home. A homeowner sees what waits on them, then the question and the live
 * choices; a professional sees their enquiries, profile and milestones.
 */
export default async function MemberHome() {
  const features = await siteFeatures();
  const cookieHeader = (await cookies())
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
  const role = await memberRole(cookieHeader);
  const today = <HomeToday role={role} boards={features.boardCollab === true} />;
  if (role === 'professional')
    return (
      <>
        <h1 className="t-title-1">Your day</h1>
        {today}
      </>
    );
  const choices = homeChoices(features);
  return (
    <>
      <h1 className="t-title-1">What would you like to design today?</h1>
      <ul className={styles.choices} data-testid="member-home-choices">
        {choices.map((c) => (
          <li key={c.key}>
            <SiteNavLink item={c.key} placement="home" href={c.href} className={styles.choice}>
              <span className={styles.icon} aria-hidden="true">
                <Icon name={c.icon} size={24} />
              </span>
              <span className={styles.text}>
                <span className="t-title-3">{c.label}</span>
                <span className={styles.body}>{c.body}</span>
              </span>
            </SiteNavLink>
          </li>
        ))}
      </ul>
      {today}
    </>
  );
}
