import type { WorkspaceEdit } from '@tatva/contracts';
import { Icon } from '@tatva/icons/web';
import { t } from './workspace-copy';
import styles from './workspace.module.css';

/**
 * AHS-P06.7: the outside-the-mark line of a finished region edit, from the API's `outside_mark`
 * (the I-02 check on the provider's picture; present only while `ahs_photo_tools` is on and the
 * check ran). Icon plus words, never colour alone. The stored picture always keeps the outside as
 * it was (Tatva's composite), so the "repainted" line says so and points at the mark's edge.
 */
export function OutsideMarkNote({ mark }: { mark: WorkspaceEdit['outside_mark'] }) {
  if (!mark) return null;
  return (
    <span className={styles.meta} data-outside-mark={mark}>
      <Icon name={mark === 'unchanged' ? 'status-success' : 'status-attention'} px={14} />{' '}
      {t(mark === 'unchanged' ? 'ws.edit.outside_unchanged' : 'ws.edit.outside_repainted')}
    </span>
  );
}
