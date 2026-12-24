'use client';

import type { SpatialSnapshotReport } from '@tatva/contracts';
import { SPATIAL_BAND_LABELS, SPATIAL_PILLAR_LABELS } from '@tatva/contracts';
import { renderSpatialSnapshotPdf } from '@tatva/pdf';
import { useState } from 'react';
import { download, safeFileName } from './format';
import styles from './spatial-index.module.css';
import type { PlanScene } from '@tatva/contracts';
import { geometryHashLine } from '@tatva/design';
import { exportHashFor } from './export-hash-line';
import { useExportHashOn } from './furniture-flag';

/**
 * SI-006: the read-only, on-screen Spatial Snapshot. It shows the one-page content the engine
 * assembled (`assembleSnapshotReport`): the overall score and band, the assessed pillars, the top
 * findings, one non-structural correction, and the honest limitations note of what a desk review
 * cannot see. It never presents an estimate as measured, nor the score as a professional assessment
 * (`uncalibrated` true, `assessmentWordingAllowed` false, enforced by the contract). The downloadable
 * PDF reuses the export pipeline and is a later step, so there is no download button here yet.
 */

export function SpatialReportView({
  report,
  scene,
}: {
  report: SpatialSnapshotReport;
  /** The plan the report was worked from (PS-04: its hash goes into the PDF's properties). */
  scene: PlanScene;
}) {
  const hashOn = useExportHashOn();
  const [busy, setBusy] = useState(false);
  const onDownload = async () => {
    setBusy(true);
    try {
      const hash = hashOn ? await exportHashFor(scene) : undefined;
      const bytes = await renderSpatialSnapshotPdf(
        report,
        hash ? { subject: geometryHashLine(hash) } : {},
      );
      // Copy into a plain ArrayBuffer so it is a valid BlobPart regardless of the backing buffer.
      const buf = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(buf).set(bytes);
      download(`${safeFileName(report.planTitle)}-spatial-snapshot.pdf`, 'application/pdf', buf);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className={styles.section} aria-label="Spatial Snapshot report">
      <div className={styles.reportHead}>
        <h3 className={styles.reportTitle}>Spatial Snapshot</h3>
        <p className={styles.reportMeta}>{report.planTitle}</p>
      </div>

      <div className={styles.head}>
        <div className={styles.overall}>
          <span className={styles.score} data-testid="si-report-overall">
            {report.overall === null ? 'Not scored' : report.overall.toFixed(1)}
          </span>
          <span className={styles.outOf}>/ 10</span>
        </div>
        <div>
          <p className={styles.band}>
            {report.band ? SPATIAL_BAND_LABELS[report.band] : 'Not enough to score yet'}
          </p>
          <p className={styles.caveat}>Estimated from the plan. Not a professional assessment.</p>
        </div>
      </div>

      {report.pillars.length > 0 && (
        <ul className={styles.compactPillars}>
          {report.pillars.map((p) => (
            <li key={p.key} className={styles.compactPillar}>
              <span>{SPATIAL_PILLAR_LABELS[p.key]}</span>
              <span className={styles.pillarValue}>{(p.value ?? 0).toFixed(1)}</span>
            </li>
          ))}
        </ul>
      )}

      {report.findings.length > 0 && (
        <ul className={styles.list}>
          {report.findings.map((f) => (
            <li key={f.id} className={styles.compactPillar} data-testid="si-report-finding">
              <span>{f.statement}</span>
            </li>
          ))}
        </ul>
      )}

      {report.correction && (
        <div className={styles.item}>
          <span className={styles.groupNote}>One thing to try</span>
          <span className={styles.statement}>{report.correction.title}</span>
          <p className={styles.reason}>{report.correction.detail}</p>
        </div>
      )}

      <p className={styles.limitations}>{report.limitationsNote}</p>
      <button
        type="button"
        className={styles.showBtn}
        disabled={busy}
        onClick={() => void onDownload()}
      >
        {busy ? 'Preparing PDF…' : 'Download PDF'}
      </button>
    </section>
  );
}
