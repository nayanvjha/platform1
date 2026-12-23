'use client';

import { Me } from '@tatva/contracts';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import styles from './member-shell.module.css';

/**
 * HZ-10 FR-7: the way to `/pro`, shown only to a member who is acting as a professional. PT-09: to
 * their Questions instead where the leads page is not on; with it, `/pro` links there itself.
 */
export function ProLink({
  href = '/pro',
  label = 'Leads',
}: {
  href?: '/pro' | '/pro/questions';
  label?: string;
}) {
  const [pro, setPro] = useState(false);
  useEffect(() => {
    let current = true;
    void memberFetch('/me', Me).then((r) => {
      if (current && r.ok) setPro(r.data.active_role === 'professional');
    });
    return () => {
      current = false;
    };
  }, []);
  return pro ? (
    <Link href={href} className={styles.headerIcon}>
      {label}
    </Link>
  ) : null;
}
