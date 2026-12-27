import { Icon } from '@tatva/icons/web';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { DescribeRoom } from '@/components/member/DescribeRoom';
import { HomeLead } from '@/components/member/HomeLead';
import { HomeNext } from '@/components/member/HomeNext';
import { HomeToday } from '@/components/member/HomeToday';
import { IdeasRail } from '@/components/member/IdeasRail';
import styles from '@/components/member/home-today.module.css';
import { Suspense } from 'react';
import { SiteNavLink } from '@/components/public/SiteNavLink';
import { memberRole } from '@/lib/member-server';
import { siteFeatures } from '@/lib/site-features';
import { homeLead } from '@/lib/site-nav';

export const metadata: Metadata = { title: { absolute: 'Home | Tatva' } };

/**
 * G-03 and UX-08: member home. A homeowner sees the sample room and its one action as on the phone,
 * then their one next step, a sentence for Tatva AI, what waits on them, their projects, the other
 * choices as quiet rows and the first ideas of their feed (UX-04's regions); with Tatva AI off the
 * question and the rows lead. A professional sees their enquiries, profile and milestones.
 */
export default async function MemberHome() {
  const features = await siteFeatures();
  const cookieHeader = (await cookies())
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
  const role = await memberRole(cookieHeader);
  const today = (
    <HomeToday
      role={role}
      boards={features.boardCollab === true}
      lastProject={features.lastProject === true}
    />
  );
  if (role === 'professional')
    return (
      <>
        <h1 className="t-title-1">Your day</h1>
        {today}
      </>
    );
  const { lead, rows } = homeLead(features);
  return (
    <>
      {lead ? (
        <HomeLead href={lead.href} />
      ) : (
        <h1 className="t-title-1">What would you like to design today?</h1>
      )}
      {features.homeNext ? (
        <HomeNext
          tools={{ ideas: features.ideas, canvas: features.canvas, design: features.redesign }}
          lastProject={features.lastProject === true}
          quiet={lead !== null}
        />
      ) : null}
      {features.describeRoom ? <DescribeRoom /> : null}
      {today}
      <ul className={styles.choices} data-testid="member-home-choices">
        {rows.map((c) => (
          <li key={c.key}>
            <SiteNavLink item={c.key} placement="home" href={c.href} className={styles.choice}>
              <Icon name={c.icon} size={24} />
              <span className={styles.text}>
                <span className="t-title-3">{c.label}</span>
                <span className={styles.body}>{c.body}</span>
              </span>
            </SiteNavLink>
          </li>
        ))}
      </ul>
      {features.ideas ? (
        <Suspense fallback={null}>
          <IdeasRail />
        </Suspense>
      ) : null}
    </>
  );
}
