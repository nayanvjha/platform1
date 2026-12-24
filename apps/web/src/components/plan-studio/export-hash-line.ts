import type { PlanScene } from '@tatva/contracts';
import { geometryHashLine, sceneGeometryHash } from '@tatva/design';
import { useEffect, useState } from 'react';

/**
 * PS-04 (`features.mvx_plan_export_hash`): the line under an export. A file made on this computer
 * from the plan on screen matches it by construction; the 3D model comes from the server's saved
 * version, so its hash is compared with the plan on screen. TODO(UX-03): the shared status line.
 */

export const EXPORT_LINE_COPY = {
  match: (date: string) => `Matches the plan on screen (checked ${date}).`,
  earlier: (version: number | null) =>
    version ? `Made from an earlier version ${version}.` : 'Made from an earlier version.',
} as const;

/** "19 Dec 2026". */
export const lineDate = (d: Date = new Date()): string =>
  d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** The hash to write into a file made from `plan` (never throws: a failure means no hash). */
export async function exportHashFor(plan: PlanScene): Promise<string | undefined> {
  try {
    return await sceneGeometryHash(plan);
  } catch {
    return undefined;
  }
}

/**
 * Runs `make` with the hash while the switch is on. Off, it runs at once with none, so the file is
 * saved in the press itself, as before.
 */
export function withExportHash(on: boolean, plan: PlanScene, make: (hash?: string) => void): void {
  if (on) void exportHashFor(plan).then(make);
  else make();
}

/** CSV has no hidden place: the hash is one last line of its own, after every row and column. */
export const csvWithHash = (csv: string, hash: string | undefined): string =>
  hash ? `${csv}${geometryHashLine(hash)}\r\n` : csv;

/** Paper has no hidden place either: a printed page says it in one small line at the end. */
export function printHashLine(doc: Document, hash: string | undefined): void {
  if (!hash) return;
  const p = doc.createElement('p');
  p.textContent = geometryHashLine(hash);
  p.style.fontSize = '8px';
  doc.body.append(p);
}

/** The line for a server file: its hash against the plan on screen. Null when the server sent none. */
export async function serverFileLine(
  plan: PlanScene,
  fileHash: string | null,
  version: number | null,
): Promise<string | null> {
  if (!fileHash) return null;
  const mine = await exportHashFor(plan);
  if (!mine) return null;
  return mine === fileHash ? EXPORT_LINE_COPY.match(lineDate()) : EXPORT_LINE_COPY.earlier(version);
}

/** The same line for a finished drawing PDF, checked again whenever the plan on screen changes. */
export function useServerFileLine(
  plan: PlanScene | undefined,
  file: { geometry_hash?: string; version: number } | null,
): string | null {
  // Kept with what it was read from, so a line about an earlier plan or file is never shown.
  const [found, setFound] = useState<{ plan: PlanScene; hash: string; line: string | null }>();
  const hash = file?.geometry_hash ?? null;
  const version = file?.version ?? null;
  useEffect(() => {
    let current = true;
    if (plan && hash)
      void serverFileLine(plan, hash, version).then((l) => {
        if (current) setFound({ plan, hash, line: l });
      });
    return () => {
      current = false;
    };
  }, [plan, hash, version]);
  return found && found.plan === plan && found.hash === hash ? found.line : null;
}
