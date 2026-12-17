import { Directory, File, Paths } from 'expo-file-system';

/** What `canvas/store.ts` and `editor/canvas-store.ts` name their files, in the documents folder. */
const KEPT = ['tatva-canvasdoc-', 'tatva-canvas-'];

/**
 * How many canvases and boards on this phone hold changes Tatva has not received. Asked before a
 * sign-out, which removes them. A copy that cannot be read is not counted: it cannot be opened
 * either.
 */
export async function countUnsavedCanvases(): Promise<number> {
  let n = 0;
  try {
    for (const entry of new Directory(Paths.document).list()) {
      if (!(entry instanceof File) || !KEPT.some((p) => entry.name.startsWith(p))) continue;
      try {
        const kept = JSON.parse(await entry.text()) as { pending?: unknown[]; dirty?: boolean };
        if (kept.pending?.length || kept.dirty) n += 1;
      } catch {
        // Not a copy this version can read.
      }
    }
  } catch {
    // No documents folder means nothing is waiting.
  }
  return n;
}

/**
 * Deletes every phone copy of a canvas or board, for every account. Called when the person signs
 * out. Not called when a session only runs out: those copies may hold unsaved work, and their names
 * are keyed to the account, so nobody else who signs in on this phone can open them.
 */
export function dropAllKeptCanvases(): void {
  try {
    for (const entry of new Directory(Paths.document).list()) {
      if (!(entry instanceof File) || !KEPT.some((p) => entry.name.startsWith(p))) continue;
      try {
        entry.delete();
      } catch {
        // One stubborn file must not stop the rest being removed.
      }
    }
  } catch {
    // No documents folder means nothing to remove.
  }
}
