/**
 * The number members see for a room design, everywhere it is written: the phone, the web, a shared
 * page, a chat card and a file name. The photo has none and the first design after it is 1; the
 * stored `number` counts the photo too. The phone works out the same in `versionOrdinal` (RR-6).
 * `alias` is the `redesign_versions` alias of the query. A photo itself answers 1.
 */
export const versionSeenNumberSql = (alias: string) => `(
  SELECT GREATEST(count(*), 1)::int FROM redesign_versions seen
   WHERE seen.project_id = ${alias}.project_id AND seen.kind <> 'original'
     AND seen.number <= ${alias}.number)`;
