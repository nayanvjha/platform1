import { Directory, File, Paths } from 'expo-file-system';

/** What `canvas/store.ts`, `canvas/uploads.ts` and `editor/canvas-store.ts` name their files, in the documents folder. */
const KEPT = ['tatva-canvasdoc-', 'tatva-canvas-', 'tatva-canvasupload-'];

/**
 * Deletes every phone copy of a canvas or board, and every unfinished upload, for every account. Called when the person signs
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
