import { Me } from '@tatva/contracts';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import type { Side } from '@/lib/push';
import { Button } from './Button';
import { THREAD } from './messaging/copy';
import { ROLE_PROMPT } from './notifications/copy';
import { EmptyState } from './EmptyState';

/**
 * A notice says nothing of which side it is for, so someone with both roles can open a conversation or
 * a job of the other one. It is not a lost connection: it offers the switch, then opens.
 */
export function WrongSide({
  to,
  title = THREAD.wrongSide(ROLE_PROMPT.tag(to)),
  onSwitched,
}: {
  to: Side;
  title?: string;
  onSwitched: () => void;
}) {
  const { setMe } = useAuth();
  const [switching, setSwitching] = useState(false);
  const [failed, setFailed] = useState(false);
  const go = async () => {
    setSwitching(true);
    setFailed(false);
    try {
      setMe(
        await api.request('/me/active-role', { method: 'PATCH', body: { role: to }, schema: Me }),
      );
      onSwitched();
    } catch {
      setFailed(true);
      setSwitching(false);
    }
  };
  return (
    <EmptyState
      icon="account"
      title={title}
      body={failed ? THREAD.wrongSideFailed : THREAD.wrongSideBody}
      action={
        <Button
          label={ROLE_PROMPT.confirm(to)}
          loading={switching}
          loadingLabel={ROLE_PROMPT.switching}
          onPress={() => void go()}
        />
      }
    />
  );
}
