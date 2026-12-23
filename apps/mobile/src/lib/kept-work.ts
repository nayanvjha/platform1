import { Directory, File, Paths } from 'expo-file-system';

/** Work on this phone that Tatva has not received. */
export interface UnsentWork {
  canvases: number;
  photos: number;
  messages: number;
  visits: number;
  quotes: number;
}

interface Kept {
  /** What the file names start with, in the documents folder. */
  starts: readonly string[];
  kind: keyof UnsentWork;
  /** How many things in the file have still to be sent. */
  unsent: (text: string) => number;
  /** Other files on the phone that the file names, which go with it. */
  names?: (text: string) => string[];
}

const KEPT: readonly Kept[] = [
  {
    // `canvas/store.ts` and `editor/canvas-store.ts`.
    starts: ['tatva-canvasdoc-', 'tatva-canvas-'],
    kind: 'canvases',
    unsent: (text) => {
      const kept = JSON.parse(text) as { pending?: unknown[]; dirty?: boolean };
      return kept.pending?.length || kept.dirty ? 1 : 0;
    },
  },
  {
    // `canvas/uploads.ts`: the photos that have not finished.
    starts: ['tatva-canvasupload-'],
    kind: 'photos',
    unsent: (text) => (JSON.parse(text) as unknown[]).length,
    // The prepared copy of each, never the photo it came from.
    names: (text) => (JSON.parse(text) as { uri: string }[]).map((u) => u.uri),
  },
  {
    // `messaging.ts`.
    starts: ['tatva-draft-'],
    kind: 'messages',
    unsent: (text) => (text.trim() ? 1 : 0),
  },
  {
    // Drafts of builds before 17 December 2026, without an account: removed, never shown or counted.
    starts: ['draft-'],
    kind: 'messages',
    unsent: () => 0,
  },
  {
    // `site-visit.ts`: cleared once the visit is sent.
    starts: ['site-visit-'],
    kind: 'visits',
    unsent: (text) => (Object.keys(JSON.parse(text) as object).length ? 1 : 0),
  },
  {
    // `quote-draft-store.ts`: removed once Tatva has the quote.
    starts: ['tatva-quotedraft-'],
    kind: 'quotes',
    unsent: () => 1,
  },
];

const keptAs = (name: string) => KEPT.find((k) => k.starts.some((s) => name.startsWith(s)));

/**
 * What a sign-out would lose: canvases and boards with unsaved changes, photos not uploaded, messages written but not
 * sent, site visits not sent, and quotes not saved. A file that cannot be read is not counted: it cannot be opened
 * either.
 */
export async function countUnsentWork(): Promise<UnsentWork> {
  const n: UnsentWork = { canvases: 0, photos: 0, messages: 0, visits: 0, quotes: 0 };
  try {
    for (const entry of new Directory(Paths.document).list()) {
      const kept = entry instanceof File ? keptAs(entry.name) : undefined;
      if (!kept || !(entry instanceof File)) continue;
      try {
        n[kept.kind] += kept.unsent(await entry.text());
      } catch {
        // Not a file this version can read.
      }
    }
  } catch {
    // No documents folder means nothing is waiting.
  }
  return n;
}

/**
 * Deletes every canvas, board, unfinished photo upload, unsent message and site visit kept on this phone, for every account.
 * Called when the person signs out. Not called when a session only runs out: those files may hold
 * unsaved work, and nobody else who signs in on this phone can open them.
 */
export function dropKeptWork(): void {
  try {
    for (const entry of new Directory(Paths.document).list()) {
      const kept = entry instanceof File ? keptAs(entry.name) : undefined;
      if (!kept || !(entry instanceof File)) continue;
      if (kept.names)
        try {
          for (const path of kept.names(entry.textSync())) new File(path).delete();
        } catch {
          // Already gone, or not a file this version can read.
        }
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
