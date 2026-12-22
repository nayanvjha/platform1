'use client';

import {
  AdminFileLink,
  CLAIM_REASONS,
  type ClaimKind,
  ProfessionalClaim,
  type StaffClaim,
  StaffClaimList,
} from '@tatva/contracts';
import { useCallback, useEffect, useState } from 'react';
import { AdminApiError, adminRead, adminSend } from '@/lib/admin-client';
import { longDate } from '@/lib/admin-list';
import { Button } from '../ui/Button';
import { SelectField, TextAreaField } from '../ui/Field';
import { Banner, StatusPill } from '../ui/Status';
import { SAVE_FAILED } from './copy';
import { Fact, RadioRow } from './Parts';
import styles from './verification.module.css';

export const CLAIM_KIND_LABEL: Readonly<Record<ClaimKind, string>> = {
  coa: 'COA registration',
  gstin: 'GSTIN',
  qualification: 'Qualification',
  experience_years: 'Years of experience',
  award: 'Award',
};

const STATE: Record<
  StaffClaim['state'],
  {
    tone: 'success' | 'info' | 'danger' | 'neutral';
    icon: 'status-success' | 'status-pending' | 'status-danger' | 'status-not-started';
    label: string;
  }
> = {
  verified: { tone: 'success', icon: 'status-success', label: 'Verified by Tatva' },
  submitted: { tone: 'info', icon: 'status-pending', label: 'Submitted, waiting' },
  rejected: { tone: 'danger', icon: 'status-danger', label: 'Rejected' },
  self_declared: { tone: 'neutral', icon: 'status-not-started', label: 'Self-declared' },
};

type Decision = 'verified' | 'needs_more' | 'rejected';
const DECISION_LABEL: Record<Decision, string> = {
  verified: 'Verify',
  needs_more: 'Needs more',
  rejected: 'Reject',
};

/**
 * HZ-03 SCR-80: the claims checklist on a verification case. One row per claim of the case's
 * professional, required kinds first: the value, its state in words, the case document holding the
 * evidence (opened in the viewer, which audits the reveal), and Verify, Needs more or Reject with a
 * reason code and a note. Only this staff action verifies a claim (FR-2). A claim changed by the
 * professional since it was read answers 409; the list reloads. Draws nothing while `mvx_pro_claims`
 * is off (the read answers 404).
 */
export function ClaimsChecklist({
  caseId,
  accessReason,
  offline = false,
  onOpenDocument,
}: {
  caseId: string;
  accessReason: string | null;
  offline?: boolean;
  onOpenDocument?: (documentId: string) => void;
}) {
  const [list, setList] = useState<StaffClaimList | null>(null);
  const [off, setOff] = useState(false);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!accessReason) return;
    try {
      setList(await adminRead(`/verifications/${caseId}/claims`, StaffClaimList, { accessReason }));
      setFailed(false);
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 404) setOff(true);
      else setFailed(true);
    }
  }, [caseId, accessReason]);

  useEffect(() => {
    // One read per case and access reason; the reason lives only in this tab.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (off || !accessReason) return null;
  if (failed && !list)
    return <Banner tone="danger" title="Couldn't load the claims. Reload the case to try again." />;
  if (!list) return <span className={styles.small}>Loading claims</span>;
  if (list.claims.length === 0)
    return (
      <span className={styles.small}>
        {list.required.length
          ? `No claims yet. Required for this trade: ${list.required.map((k) => CLAIM_KIND_LABEL[k]).join(', ')}.`
          : 'No claims yet.'}
      </span>
    );

  return (
    <ul className={styles.rows} aria-label="Claims">
      {list.claims.map((c) => (
        <ClaimRow
          key={c.id}
          caseId={caseId}
          claim={c}
          required={list.required.includes(c.kind)}
          open={open === c.id}
          offline={offline}
          accessReason={accessReason}
          onToggle={() => setOpen((o) => (o === c.id ? null : c.id))}
          onOpenDocument={onOpenDocument}
          onDecided={() => {
            setOpen(null);
            void load();
          }}
        />
      ))}
    </ul>
  );
}

function ClaimRow({
  caseId,
  claim,
  required,
  open,
  offline,
  accessReason,
  onToggle,
  onOpenDocument,
  onDecided,
}: {
  caseId: string;
  claim: StaffClaim;
  required: boolean;
  open: boolean;
  offline: boolean;
  accessReason: string;
  onToggle: () => void;
  onOpenDocument?: (documentId: string) => void;
  onDecided: () => void;
}) {
  const [decision, setDecision] = useState<Decision | null>(null);
  const [reasonCode, setReasonCode] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // HZ-03: a photo attached from the claim itself is not a case document; it is opened through the
  // same audited private file read, on a click, never on its own.
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoFailed, setPhotoFailed] = useState(false);
  const s = STATE[claim.state];
  const needsReason = decision !== null && decision !== 'verified';
  const ready = decision !== null && (!needsReason || reasonCode !== '');

  async function openPhoto() {
    setPhotoFailed(false);
    try {
      const link = await adminRead(`/files/${claim.evidence_file_id}`, AdminFileLink, {
        accessReason,
      });
      setPhoto(link.url);
    } catch {
      setPhotoFailed(true);
    }
  }

  async function decide() {
    if (!decision || !ready) return;
    setSaving(true);
    setProblem(null);
    try {
      await adminSend(
        'POST',
        `/verifications/${caseId}/claims/${claim.id}/decision`,
        {
          decision,
          reason_code: needsReason ? reasonCode : null,
          note: note.trim() || null,
          value_seen: claim.value,
        },
        ProfessionalClaim,
        `Claim ${CLAIM_KIND_LABEL[claim.kind]}: ${DECISION_LABEL[decision]}`,
      );
      onDecided();
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 409) {
        setProblem(
          'The professional changed this value since you opened it. The list has reloaded.',
        );
        onDecided();
      } else setProblem(SAVE_FAILED);
    } finally {
      setSaving(false);
    }
  }

  return (
    <li className={styles.row} data-on={open || undefined}>
      <div className={styles.rowHead}>
        <button
          type="button"
          className={styles.rowHeadButton}
          aria-expanded={open}
          onClick={onToggle}
        >
          <span className={styles.rowTitle}>
            {CLAIM_KIND_LABEL[claim.kind]}
            {required ? ' (required)' : ''}
          </span>
          <span className={styles.small}>{claim.value}</span>
        </button>
        <StatusPill tone={s.tone} icon={s.icon} label={s.label} />
      </div>
      {open ? (
        <div className={styles.ctl}>
          {claim.decided_on ? (
            <Fact label="Decided">{longDate(`${claim.decided_on}T06:30:00Z`)}</Fact>
          ) : null}
          {claim.reason_code ? (
            <Fact label="Reason">
              {(CLAIM_REASONS as Record<string, string>)[claim.reason_code] ?? claim.reason_code}
            </Fact>
          ) : null}
          {claim.note ? <Fact label="Note">{claim.note}</Fact> : null}
          <Fact label="Evidence">
            {claim.evidence_document_id && onOpenDocument ? (
              <Button
                variant="tertiary"
                size="sm"
                onClick={() => onOpenDocument(claim.evidence_document_id!)}
              >
                Open the document
              </Button>
            ) : claim.evidence_file_id ? (
              <Button
                variant="tertiary"
                size="sm"
                disabled={offline}
                onClick={() => void openPhoto()}
              >
                Open the attached photo
              </Button>
            ) : (
              'Compare with the case documents'
            )}
          </Fact>
          {photoFailed ? (
            <Banner
              tone="danger"
              urgent
              title="Couldn't open the photo. It may still be processing, or your role cannot open it."
            />
          ) : null}
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link
            <img
              className={styles.claimPhoto}
              src={photo}
              alt={`Evidence for ${CLAIM_KIND_LABEL[claim.kind]} ${claim.value}`}
              referrerPolicy="no-referrer"
            />
          ) : null}
          {problem ? <Banner tone="danger" urgent title={problem} /> : null}
          <fieldset className={styles.ctl} aria-label="Decision">
            {(Object.keys(DECISION_LABEL) as Decision[]).map((d) => (
              <RadioRow
                key={d}
                name={`claim-${claim.id}`}
                value={d}
                label={DECISION_LABEL[d]}
                checked={decision === d}
                disabled={offline || saving}
                onChange={() => setDecision(d)}
              />
            ))}
          </fieldset>
          {needsReason ? (
            <SelectField
              label="Reason"
              value={reasonCode}
              disabled={offline || saving}
              onChange={(e) => setReasonCode(e.target.value)}
            >
              <option value="">Choose a reason</option>
              {Object.entries(CLAIM_REASONS).map(([code, text]) => (
                <option key={code} value={code}>
                  {text}
                </option>
              ))}
            </SelectField>
          ) : null}
          <TextAreaField
            label="Note for the team (optional)"
            value={note}
            maxLength={500}
            disabled={offline || saving}
            onChange={(e) => setNote(e.target.value)}
          />
          <Button
            variant="secondary"
            size="sm"
            loading={saving}
            loadingLabel="Saving"
            disabled={offline || !ready}
            onClick={() => void decide()}
          >
            Record decision
          </Button>
        </div>
      ) : null}
    </li>
  );
}
