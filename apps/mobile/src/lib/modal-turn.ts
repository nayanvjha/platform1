/**
 * iOS shows one native modal at a time from a screen. Asked to show a second one while the first
 * is still sliding away, it refuses without an error, and React Native records it as shown: the
 * button that opened it then looks dead. Android has no such rule.
 *
 * So a modal says when it starts and finishes closing, and the next one waits for its turn.
 *
 * The same goes for a question inside a sheet: told to close both, iOS closes only the question and
 * the sheet stays on the screen. `TurnModal` closes the question first, then its sheet.
 */

/** The longest a closing modal holds the next one back, for when iOS never says it has finished. */
export const CLOSE_LIMIT_MS = 700;

interface Closing {
  timer: ReturnType<typeof setTimeout>;
  done: () => void;
}

const closing = new Map<object, Closing>();
const waiting = new Set<() => void>();

/** Says `modal` is closing; `done` runs when it has gone. Saying it again starts the limit anew. */
export function modalClosing(modal: object, done: () => void): void {
  clearTimeout(closing.get(modal)?.timer);
  closing.set(modal, { timer: setTimeout(() => modalClosed(modal), CLOSE_LIMIT_MS), done });
}

export function modalClosed(modal: object): void {
  const was = closing.get(modal);
  if (!was) return;
  clearTimeout(was.timer);
  closing.delete(modal);
  was.done();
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
