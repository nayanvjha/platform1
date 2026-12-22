'use client';

import { RevokeBadgeResult, StaffBadges } from '@tatva/contracts';
import { useCallback, useEffect, useState } from 'react';
import { Panel } from '@/components/admin/Operations';
import styles from '@/components/admin/operations.module.css';
import extras from '@/components/admin/professional-extras.module.css';
import { ReasonDialog } from '@/components/admin/ReasonDialog';
import { Button } from '@/components/ui/Button';
import { adminRead, adminSend, isSignedOut } from '@/lib/admin-client';
import { longDate } from '@/lib/admin-list';

type Grant = StaffBadges['items'][number];

/**
 * HZ-11 FR-5: every badge grant, past and present. Staff can take one away with a reason, which
 * holds it back for 30 days; there is no way to give one. Nothing shows while the switch is off.
 */
export function BadgesPanel({
  professionalId,
  disabled,
}: {
  professionalId: string;
  disabled: boolean;
}) {
  const [items, setItems] = useState<Grant[] | null>(null);
  const [target, setTarget] = useState<Grant | null>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(() => {
    adminRead(`/professionals/${professionalId}/badges`, StaffBadges)
      .then((r) => setItems(r.items))
      .catch(() => setItems(null));
  }, [professionalId]);
  useEffect(load, [load]);

  async function revoke(grant: Grant, reason: string) {
    setSaving(true);
    setProblem(null);
    try {
      await adminSend(
        'POST',
        `/professionals/${professionalId}/badges/${grant.code}/revoke`,
        undefined,
        RevokeBadgeResult,
        reason,
      );
      setTarget(null);
      load();
    } catch (err) {
      if (!isSignedOut(err)) setProblem('The badge could not be removed. Reload and try again.');
    } finally {
      setSaving(false);
    }
  }

  if (items === null) return null;
  return (
    <Panel title="Badges">
      {items.length === 0 ? (
        <p className={styles.small}>No badge has been granted.</p>
      ) : (
        <ul className={extras.rows} aria-label="Badges">
          {items.map((g) => (
            <li key={`${g.code}-${g.granted_at}`}>
              <span className={extras.rowText}>
                {g.label}
                <span className={styles.small}>
                  Granted {longDate(g.granted_at)}
                  {g.revoked_at ? `. Removed ${longDate(g.revoked_at)}` : ''}
                  {g.revoke_reason ? `: ${g.revoke_reason}` : ''}
                </span>
              </span>
              {g.revoked_at ? null : (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={disabled}
                  aria-label={`Remove badge: ${g.label}`}
                  onClick={() => setTarget(g)}
                >
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <ReasonDialog
        open={target !== null}
        title="Remove this badge?"
        body="It is hidden at once and cannot return for 30 days. The professional sees your reason."
        level="C1"
        confirmLabel="Remove badge"
        confirmLoadingLabel="Saving"
        submitting={saving}
        error={problem}
        onConfirm={(reason) => {
          if (target) void revoke(target, reason);
        }}
        onClose={() => {
          setTarget(null);
          setProblem(null);
        }}
      />
    </Panel>
  );
}
