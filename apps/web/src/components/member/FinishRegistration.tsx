'use client';

import { buttonClass } from '@tatva/ui-web';
import { EmptyState } from '@tatva/ui-web/states/EmptyState';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { PRO_REGISTER_PATH, readRegistration } from '@/lib/pro-registration';

/**
 * A professional's page that came back empty-handed: when the account has the professional side but
 * registration was never started, the way on is to register, not to try again. In every other case
 * (and while this is being read) it says what the page said before.
 */
export function FinishRegistration({
  children = null,
  headingLevel = 1,
}: {
  children?: ReactNode;
  headingLevel?: 1 | 2;
}) {
  const [notStarted, setNotStarted] = useState(false);
  useEffect(() => {
    let live = true;
    void readRegistration().then((r) => live && setNotStarted(r.kind === 'not_started'));
    return () => {
      live = false;
    };
  }, []);
  if (!notStarted) return children;
  return (
    <div data-testid="finish-registration">
      <EmptyState
        icon="account"
        title="Register your work first"
        headingLevel={headingLevel}
        action={
          <Link href={PRO_REGISTER_PATH} className={buttonClass('primary')}>
            Start registration
          </Link>
        }
      >
        Tell us your trade and where you work. It takes six short steps.
      </EmptyState>
    </div>
  );
}
