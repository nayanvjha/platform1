'use client';

import type { AdminProfessionalRecord } from '@tatva/contracts';
import { MiniTable, Panel } from '@/components/admin/Operations';
import styles from '@/components/admin/operations.module.css';
import extras from '@/components/admin/professional-extras.module.css';
import { checkedText, QualificationWords, StaffLogo } from '@/components/admin/ProfessionalExtras';
import { Button } from '@/components/ui/Button';
import { declarationText, EXTRAS_COPY, priceText } from '@/lib/professional-extras';

export type Qualification = AdminProfessionalRecord['qualifications'][number];

/**
 * What the professional added about themselves and what they accepted (D-PM-06 to D-PM-10): the logo,
 * the declaration, qualifications with the staff check, and their own typical prices.
 */
export function ExtrasPanels({
  record: r,
  reason,
  disabled,
  onCheck,
}: {
  record: AdminProfessionalRecord;
  /** The access reason given for the record; the logo is opened with it. */
  reason: string | null;
  disabled: boolean;
  onCheck: (q: Qualification) => void;
}) {
  return (
    <>
      <div className={styles.cols}>
        <Panel title="Logo">
          <StaffLogo fileId={r.logo_file_id} reason={reason} name={r.display_name} />
        </Panel>
        <Panel title="Declaration">
          {r.declarations.length > 0 ? (
            r.declarations.map((d) => (
              <p key={`${d.case_id}-${d.accepted_at}`} className={styles.small}>
                {declarationText(d)}
              </p>
            ))
          ) : (
            <p className={styles.small}>
              {r.cases.length > 0 ? EXTRAS_COPY.notRecorded : EXTRAS_COPY.nothingSent}
            </p>
          )}
        </Panel>
      </div>

      <Panel title="Qualifications">
        {r.qualifications.length > 0 ? (
          <ul className={extras.rows} aria-label="Qualifications">
            {r.qualifications.map((q) => (
              <li key={q.id}>
                <span className={extras.rowText}>
                  <QualificationWords q={q} />
                  <span className={styles.small}>{checkedText(q)}</span>
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={disabled}
                  aria-label={
                    q.checked_at ? `Remove check: ${q.title}` : `Mark as checked: ${q.title}`
                  }
                  onClick={() => onCheck(q)}
                >
                  {q.checked_at ? 'Remove check' : 'Mark as checked'}
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.small}>{EXTRAS_COPY.noQualifications}</p>
        )}
      </Panel>

      <Panel title="Prices" table={r.rates.length > 0}>
        {r.rates.length > 0 ? (
          <MiniTable
            caption="Typical prices, typed by the professional"
            rows={r.rates}
            rowKey={(p) => String(r.rates.indexOf(p))}
            columns={[
              { key: 'price', label: 'Their price', render: priceText },
              { key: 'note', label: 'Their note', render: (p) => p.note ?? 'None' },
            ]}
          />
        ) : (
          <p className={styles.small}>{EXTRAS_COPY.noPrices}</p>
        )}
      </Panel>
    </>
  );
}
