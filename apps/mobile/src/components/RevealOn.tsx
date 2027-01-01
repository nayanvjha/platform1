import { type ReactNode, useContext, useEffect, useRef } from 'react';
import { View } from 'react-native';
import { SheetReveal } from '@/lib/sheet-reveal';

/**
 * A field that is scrolled into sight each time `press` goes up. A form longer than the phone shows
 * "Choose a timeline." under its button bar, and the button looked dead (first-hour walk, 29 Dec
 * 2026). Count presses of the button, not errors: a second press with the same thing missing moves
 * there again, and typing never moves the page. Inside a PushedScreen or a sheet.
 */
export function RevealOn({ press, children }: { press: number; children: ReactNode }) {
  const reveal = useContext(SheetReveal);
  const ref = useRef<View>(null);
  const seen = useRef(press);
  useEffect(() => {
    if (press > seen.current && ref.current) reveal?.(ref.current);
    seen.current = press;
  }, [press, reveal]);
  return (
    <View ref={ref} collapsable={false}>
      {children}
    </View>
  );
}
