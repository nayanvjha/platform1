'use client';

/**
 * PT-10 FR-1: Report on an edited look. Its picture comes from the edit's own run, not from an idea
 * on the page, so the picture's id is read from that run. Nothing shows until it is known.
 */
import type { RedesignVersion } from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { ReportBlock } from '@/components/community/ReportBlock';
import { readRun } from '@/components/ai-helpers/ai-client';

export function EditedReport({
  version,
  read = readRun,
}: {
  version: Pick<RedesignVersion, 'run_id' | 'file_id'>;
  read?: typeof readRun;
}) {
  const [output, setOutput] = useState<string | null>(null);
  const { run_id: runId, file_id: fileId } = version;
  useEffect(() => {
    if (!runId) return;
    let live = true;
    void read(runId).then((r) => {
      if (live && r.ok) setOutput(r.data.outputs.find((o) => o.file_id === fileId)?.id ?? null);
    });
    return () => {
      live = false;
    };
  }, [runId, fileId, read]);
  return output ? <ReportBlock target={{ type: 'ai_output', id: output }} /> : null;
}
