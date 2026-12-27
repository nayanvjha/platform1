/**
 * The number members see for a room design, everywhere it is written: the phone, the web, a shared
 * page, a chat card and a file name. The photo has none and the first design after it is 1; the
 * stored `number` counts the photo too. The phone works out the same in `versionOrdinal` (RR-6).
 * A deleted version is not counted, as it is not in the list the phone counts (AI-12 FR-10).
 * `alias` is the `redesign_versions` alias of the query. A photo itself answers 1.
 */
export const versionSeenNumberSql = (alias: string) => `(
  SELECT GREATEST(count(*), 1)::int FROM redesign_versions seen
   WHERE seen.project_id = ${alias}.project_id AND seen.kind <> 'original'
     AND seen.deleted_at IS NULL
     AND seen.number <= ${alias}.number)`;

/**
 * The version an approval shows. The record itself keeps the stored number, which tells the photo
 * from the first design; for a room design the reader gets the number they see everywhere else.
 * `alias` is the `approvals` alias of the query.
 */
export const approvalSeenVersionSql = (alias: string) => `(
  CASE WHEN ${alias}.subject_kind = 'redesign' THEN coalesce(
    (SELECT ${versionSeenNumberSql('rv')} FROM redesign_versions rv WHERE rv.id = ${alias}.subject_ref_id),
    ${alias}.subject_version) ELSE ${alias}.subject_version END)`;
