import { claimPublicLabel, type PublicClaims } from '@tatva/contracts';
import { type DbHandle, schema } from '@tatva/db';
import { and, asc, eq, ne, sql } from 'drizzle-orm';

/**
 * HZ-03 claim reads and writes that other services share without a dependency on
 * `ProfessionalsService` (which itself calls `syncProfileClaim`).
 */
type Runner = Pick<DbHandle['db'], 'select' | 'update' | 'delete'>;

/**
 * HZ-03 FR-7 for numbers edited on the profile itself (Edit profile, or a re-review applied): a
 * COA number or GSTIN that changes takes its claim with it, with no decision left on it. A
 * verified claim goes back to `submitted` with the new value, so its badge hides until staff check again; a
 * removed number removes its claim. Runs inside the caller's transaction.
 */
export async function syncProfileClaim(
  tx: Runner,
  professionalId: string,
  kind: 'coa' | 'gstin',
  next: string | null,
): Promise<void> {
  const t = schema.professionalClaims;
  const mine = and(eq(t.professionalId, professionalId), eq(t.kind, kind));
  const value = next?.trim() || null;
  if (!value) {
    await tx.delete(t).where(mine);
    return;
  }
  await tx
    .update(t)
    .set({
      value,
      // Verified waits for a new check; a rejection belonged to the old value, so the new one is
      // only declared; a declared or waiting claim keeps its state.
      state: sql`CASE ${t.state} WHEN 'verified' THEN 'submitted' WHEN 'rejected' THEN 'self_declared'
                 ELSE ${t.state} END`,
      decidedByStaffId: null,
      decidedAt: null,
      reasonCode: null,
      updatedAt: new Date(),
    })
    .where(and(mine, ne(t.value, value)));
}

/** Homeowners' view of one professional's claims (FR-6): verified with the day, never rejected. */
export async function publicClaimsOf(tx: Runner, professionalId: string): Promise<PublicClaims> {
  const t = schema.professionalClaims;
  const rows = await tx
    .select()
    .from(t)
    .where(and(eq(t.professionalId, professionalId), ne(t.state, 'rejected')))
    .orderBy(asc(t.kind), asc(t.createdAt));
  const out: PublicClaims = { verified: [], self_declared: [] };
  for (const r of rows) {
    const label = claimPublicLabel(r.kind, r.value);
    if (r.state === 'verified')
      out.verified.push({
        kind: r.kind,
        label,
        decided_on: r.decidedAt ? r.decidedAt.toISOString().slice(0, 10) : null,
      });
    else out.self_declared.push({ kind: r.kind, label, decided_on: null });
  }
  return out;
}
