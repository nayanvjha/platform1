'use client';

import type { AdminCanvasTemplateFull } from '@tatva/contracts';
import { TemplatePreview } from '@/components/canvas/templates/TemplatePreview';
import { templateAdminFileSrc } from '@/lib/template-admin-model';
import styles from './templates.module.css';

/** Every page, read only, drawn the way members and exports see it. */
export function TemplateAdminPreview({ full }: { full: AdminCanvasTemplateFull }) {
  return (
    <div className={styles.preview}>
      <TemplatePreview full={full} variant="display" pages="all" fileSrc={templateAdminFileSrc} />
    </div>
  );
}
