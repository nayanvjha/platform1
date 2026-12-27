import { Fragment, type ReactNode, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { space } from '@/theme';
import { Skeleton } from '../States';

/** Rows held while nothing of the page is drawn yet: about a screen of a small phone. */
const FIRST_ROWS = 6;
/** After this the page draws what it has: one slow answer never hides the rest for long. */
export const IN_ORDER_WAIT_MS = 4000;

export interface OrderedPart {
  key: string;
  /** Its answer is in, whether it brought something, nothing or a failure. */
  ready: boolean;
  /** It loads for itself, so it is mounted, out of sight, while it waits for its turn. */
  loads?: boolean;
  /** It loaded for itself and has nothing to show, so it takes no room. */
  empty?: boolean;
  node: ReactNode;
}

/**
 * UX-06: a page made of many answers fills from the top down. A part is drawn once every part above
 * it is settled, so nothing already on screen moves. A part further down that loads for itself is
 * mounted out of sight, so it loads at the same time as the others and not after them.
 */
export function InOrder({ parts }: { parts: readonly OrderedPart[] }) {
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setWaited(true), IN_ORDER_WAIT_MS);
    return () => clearTimeout(t);
  }, []);
  const first = waited ? -1 : parts.findIndex((p) => !p.ready);
  const shown = first === -1 ? parts.length : first;
  return (
    <>
      {parts.map((p, i) =>
        p.loads ? (
          <View key={p.key} style={i >= shown || p.empty ? styles.away : styles.part}>
            {p.node}
          </View>
        ) : i < shown ? (
          <Fragment key={p.key}>{p.node}</Fragment>
        ) : null,
      )}
      {first === -1 ? null : (
        <View testID="in-order-loading">
          {Array.from({ length: first === 0 ? FIRST_ROWS : 1 }, (_, i) => (
            <Skeleton key={i} preset="row" now={first > 0} />
          ))}
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  away: { display: 'none' },
  // The page's own space between its parts.
  part: { gap: space[16] },
});
