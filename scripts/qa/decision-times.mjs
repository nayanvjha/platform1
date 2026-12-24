#!/usr/bin/env node
// QA-04 FR-4 and AC-3 (MK-3): every verification decision of a test week has a recorded reason and
// a time to decision; a case that took more than 2 working days, or is still waiting after 2, is
// listed. Reads a staff export; prints case ids only, no names.
//
// Export (staging, read only), one JSON array, from psql:
//   SELECT json_agg(t) FROM (
//     SELECT c.id, c.status, c.submitted_at, c.decided_at,
//            (SELECT a.reason FROM audit_log a
//              WHERE a.entity_id = c.id AND a.action IN ('verification.decide',
//                    'verification.decide_rereview')
//              ORDER BY a.id DESC LIMIT 1) AS reason
//       FROM verification_cases c WHERE c.submitted_at >= :'from') t;
//
// usage: node scripts/qa/decision-times.mjs <cases.json> [--as-of 2027-01-01T00:00:00Z]
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const IST = 5.5 * 3600e3;
const DAY = 24 * 3600e3;

/** Working time between two moments, in days: Monday to Friday, India time. Holidays not known. */
export function workingDays(from, to) {
  let t = new Date(from).getTime() + IST;
  const end = new Date(to).getTime() + IST;
  let ms = 0;
  while (t < end) {
    const next = Math.min(end, (Math.floor(t / DAY) + 1) * DAY);
    const weekday = new Date(t).getUTCDay();
    if (weekday !== 0 && weekday !== 6) ms += next - t;
    t = next;
  }
  return ms / DAY;
}

/** A decided case has `decided_at`; one still pending is measured up to `asOf`. */
export function judge(cases, asOf) {
  const rows = cases
    .filter((c) => c.status !== 'withdrawn')
    .map((c) => {
      const days = workingDays(c.submitted_at, c.decided_at ?? asOf);
      return {
        id: c.id,
        decided: Boolean(c.decided_at),
        reason: Boolean(c.reason?.trim()),
        days,
        late: days > 2,
      };
    });
  const decided = rows.filter((r) => r.decided);
  return {
    rows,
    decided: decided.length,
    withoutReason: decided.filter((r) => !r.reason).map((r) => r.id),
    late: rows.filter((r) => r.late).map((r) => r.id),
  };
}

export function main(argv, { log = console.log, now = new Date() } = {}) {
  const at = argv.indexOf('--as-of');
  const result = judge(
    JSON.parse(readFileSync(argv[0], 'utf8')) ?? [],
    at >= 0 ? argv[at + 1] : now,
  );
  log('| Case | Decided | Reason recorded | Working days | Beyond 2 |');
  log('|---|---|---|---|---|');
  for (const r of result.rows)
    log(
      `| ${r.id} | ${r.decided ? 'yes' : 'no'} | ${r.decided ? (r.reason ? 'yes' : 'NO') : ''} | ${r.days.toFixed(2)} | ${r.late ? 'yes' : 'no'} |`,
    );
  log(
    `${result.rows.length} cases, ${result.decided} decided, ${result.withoutReason.length} decisions without a reason, ${result.late.length} beyond 2 working days`,
  );
  return result.decided > 0 && result.withoutReason.length === 0 ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exit(main(process.argv.slice(2)));
