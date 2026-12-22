'use client';

import { Me } from '@tatva/contracts';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { memberFetch } from '@/lib/member-api';

/** HZ-10 FR-7: the way to `/pro`, shown only to a member who is acting as a professional. */
export function ProLink() {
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
  return pro ? <Link href="/pro">Leads</Link> : null;
}
