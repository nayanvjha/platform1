import { useImperativeHandle, useState, type ComponentProps, type Ref } from 'react';
import { CreateSheet } from './CreateSheet';

export interface CreateHandle {
  open: () => void;
}

/**
 * Holds whether the Create sheet is open. Kept out of the tab layout: held there, one press drew
 * the bar, every open tab and every header again before the sheet could appear (UX-02 AC-4).
 */
export function CreateHost({
  ref,
  ...rest
}: Omit<ComponentProps<typeof CreateSheet>, 'visible' | 'onClose'> & { ref: Ref<CreateHandle> }) {
  const [open, setOpen] = useState(false);
  useImperativeHandle(ref, () => ({ open: () => setOpen(true) }), []);
  return <CreateSheet {...rest} visible={open} onClose={() => setOpen(false)} />;
}
