'use client';

import { OnboardingHomeownerState } from '@tatva/contracts';
import { EmptyState } from '@tatva/ui-web/states/EmptyState';
import { ErrorPanel } from '@tatva/ui-web/states/ErrorPanel';
import { buttonClass } from '@tatva/ui-web';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { IntentStep, type IntentDraft } from '@/components/welcome/IntentStep';
import { WELCOME_COPY } from '@/content/site/welcome';
import { memberFetch } from '@/lib/member-api';
import { signInFor } from '@/lib/member-shell';
import { RowSkeleton } from './NotificationsList';
import styles from './account.module.css';

const C = WELCOME_COPY.intent;
const HERE = '/account/interests';

/**
 * UX-05 FR-8: Account's "Change my interests and goals", the welcome's own choices already filled.
 * The server keeps them on the project the member has, so nothing here can make a second one. With
 * taste on, Save goes on to the picks in Your taste, as the phone does.
 */
export function ChangeInterests({ taste }: { taste: boolean }) {
  const [initial, setInitial] = useState<IntentDraft | 'loading' | 'failed' | 'not_for'>('loading');
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    void memberFetch('/me/onboarding/homeowner', OnboardingHomeownerState).then((r) => {
      if (!live) return;
      if (!r.ok) {
        if (r.status === 401) return window.location.assign(signInFor(HERE));
        // Only a homeowner has a first project to change.
        return setInitial(r.code === 'ROLE_NOT_HELD' ? 'not_for' : 'failed');
      }
      const a = r.data.answers;
      setInitial({
        intent: r.data.intent,
        city: a.city ?? '',
        pincode: a.pincode ?? '',
        room: a.room ?? '',
        budget: a.budget_band ?? '',
        rooms: [],
        styles: [],
      });
    });
    return () => {
      live = false;
    };
  }, [tick]);

  return (
    <div className={styles.page} data-testid="change-interests">
      <h1 className="t-title-1">{C.changeRow}</h1>
      {initial === 'loading' ? (
        <RowSkeleton label="Loading your answers" />
      ) : initial === 'failed' ? (
        <ErrorPanel
          title={C.changeLoadFailed}
          onRetry={() => {
            setInitial('loading');
            setTick((t) => t + 1);
          }}
        />
      ) : initial === 'not_for' ? (
        <EmptyState
          icon="status-info"
          title="This is for homeowners"
          action={
            <Link href="/account" className={buttonClass('secondary')}>
              Back to Account
            </Link>
          }
        >
          These answers belong to a home project.
        </EmptyState>
      ) : (
        <>
          <p className={styles.muted}>{C.changeLede}</p>
          <IntentStep
            changing
            initial={initial}
            doneHref={taste ? '/account/taste?edit=1' : '/account'}
          />
          <p>
            <Link href="/account">Back to Account</Link>
          </p>
        </>
      )}
    </div>
  );
}
