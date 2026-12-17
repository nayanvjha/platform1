import { createContext, useContext, useRef } from 'react';
import type { NativeMethods } from 'react-native';

/** A drawn element the sheet can place (a View or a Text). */
export type Revealed = Pick<NativeMethods, 'measureLayout'>;

/**
 * A sheet is often longer than the phone, with its button pinned under it. A message that appears
 * at the end of the form was then out of sight, and the button looked dead. The sheet gives this
 * function to what is inside it, and a problem (a danger Banner, or a danger line that is
 * announced) scrolls itself into view when it appears.
 */
export const SheetReveal = createContext<((node: Revealed) => void) | null>(null);

/** Props for the message's outer element; nothing outside a sheet, or when `on` is false. */
export function useRevealInSheet<T extends Revealed>(on: boolean) {
  const reveal = useContext(SheetReveal);
  const ref = useRef<T>(null);
  const shown = useRef(false);
  if (!on || !reveal) return undefined;
  return {
    ref,
    onLayout: () => {
      if (shown.current || !ref.current) return;
      shown.current = true;
      reveal(ref.current);
    },
  };
}
