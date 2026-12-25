import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useState,
  type ComponentProps,
  type Ref,
} from 'react';
import { CreateSheet } from './CreateSheet';

export interface CreateHandle {
  open: () => void;
  /** The finger is on Create (true) or has left it (false), whether or not it was a press. */
  touch: (down: boolean) => void;
}

/** A window that shows nothing must never outlive the touch that asked for it. */
const ARMED_FOR = 1000;

/**
 * Holds whether the Create sheet is open. Kept out of the tab layout: held there, one press drew
 * the bar, every open tab and every header again before the sheet could appear (UX-02 AC-4).
 */
export function CreateHost({
  ref,
  ...rest
}: Omit<ComponentProps<typeof CreateSheet>, 'visible' | 'armed' | 'onClose'> & {
  ref: Ref<CreateHandle>;
}) {
  const [open, setOpen] = useState(false);
  const [armed, setArmed] = useState(false);
  useImperativeHandle(ref, () => ({ open: () => setOpen(true), touch: setArmed }), []);
  useEffect(() => {
    if (!armed) return undefined;
    const t = setTimeout(() => setArmed(false), ARMED_FOR);
    return () => clearTimeout(t);
  }, [armed]);
  const close = useCallback(() => {
    setOpen(false);
    setArmed(false);
  }, []);
  return <CreateSheet {...rest} visible={open} armed={armed} onClose={close} />;
}
