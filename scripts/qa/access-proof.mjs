#!/usr/bin/env node
// QA-08 FR-2 and AC-1: the other-member proof, from what the running application answered, not from
// the wording of the tests. While the API tests run, the harness asks for every address a member reads
// a second and third time as two unrelated members (apps/api/test/harness.ts). A route that takes a
// record's id is proved when at some address its member was answered 200 and both others 403 or 404.
// Where another member is also answered 200, the route is listed with what came back, for a person to
// judge: a public record reads the same for all; anything else is a failure. A route with no id in its
// path answers from the caller's own records and is listed with what the others saw.
// usage: ACCESS_LOG=/tmp/access.ndjson npx vitest run <the files in route-tests.csv>   (apps/api)
//        node scripts/qa/access-proof.mjs <access.ndjson> <routes-new.csv>
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const pattern = (path) => new RegExp(`^${path.replace(/:[A-Za-z]+/g, '[^/]+')}$`);

/** One row for each route: refused, same bytes for all, another 200, or never read by a member. */
export function prove(routes, log) {
  const fixed = new Set(routes.filter((r) => !r.path.includes('/:')).map((r) => r.path));
  return routes.map((route) => {
    const re = pattern(route.path);
    const own = !route.path.includes('/:');
    // A fixed path wins over a pattern with an id in the same place (/boards/invitations).
    const reads = log.filter((h) => {
      const path = h.u.split('?')[0];
      return (
        h.m === route.method &&
        (h.s === 200 || h.s === 302) &&
        re.test(path) &&
        (own || !fixed.has(path))
      );
    });
    const refused = (o) => o.s === 403 || o.s === 404;
    let state = 'never read';
    if (reads.length > 0) {
      const answers = reads.flatMap((r) => r.others);
      if (answers.every(refused)) state = 'refused';
      else if (answers.some((o) => o.s === 200 && o.same)) state = 'same bytes for another member';
      else if (answers.some((o) => o.s === 200)) state = 'another member got 200';
      else state = 'not proved';
      // Refused wherever it was read, except some addresses: those are what a person checks.
    }
    return { path: route.path, access: route.access, own, state, reads: reads.length };
  });
}

/** `method,path,declared access,…` from routes.py; the GET rows a member session reads. */
export function memberReads(csv) {
  return csv
    .trim()
    .split('\n')
    .slice(1)
    .map((line) => line.split(','))
    .filter(([method, path, access]) => method === 'GET' && access === 'session' && path)
    .map(([method, path, access]) => ({ method, path, access }));
}

export function main(argv, { log = console.log } = {}) {
  const seen = readFileSync(argv[0], 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l));
  const rows = prove(memberReads(readFileSync(argv[1], 'utf8')), seen);
  log('path,takes an id,state,member reads probed');
  for (const r of rows) log(`${r.path},${r.own ? 'no' : 'yes'},${r.state},${r.reads}`);
  return rows.every((r) => r.own || r.state === 'refused') ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exit(main(process.argv.slice(2)));
