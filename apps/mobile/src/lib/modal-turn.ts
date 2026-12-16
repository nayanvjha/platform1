/**
 * iOS shows one native modal at a time from a screen. Asked to show a second one while the first
 * is still sliding away, it refuses without an error, and React Native records it as shown: the
 * button that opened it then looks dead. Android has no such rule.
 *
 * So a modal says when it starts and finishes closing, and the next one waits for its turn.
 */

/** The longest a closing modal holds the next one back, for when iOS never says it has finished. */
export const CLOSE_LIMIT_MS = 700;

const closing = new Map<object, ReturnType<typeof setTimeout>>();
const waiting = new Set<() => void>();

export function modalClosing(modal: object): void {
  clearTimeout(closing.get(modal));
  closing.set(
    modal,
    setTimeout(() => modalClosed(modal), CLOSE_LIMIT_MS),
  );
}

export function modalClosed(modal: object): void {
  if (!closing.has(modal)) return;
  clearTimeout(closing.get(modal));
  closing.delete(modal);
  if (closing.size > 0) return;
  const next = [...waiting];
  waiting.clear();
  next.forEach((show) => show());
}

/** Runs `show` now, or once every closing modal has gone. Returns a way to give up the place. */
export function whenModalsClosed(show: () => void): () => void {
  if (closing.size === 0) {
    show();
    return () => undefined;
  }
  waiting.add(show);
  return () => void waiting.delete(show);
}
