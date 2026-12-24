// PS-04 AC-7: `web-ifc` (MPL-2.0) is a test tool only, so it must be in 0 production bundle
// files. Run after the build: node scripts/check-bundle-licences.mjs [dir ...]
// Exits 1 naming each file, and 1 when a folder is missing or holds no file, so a build that did
// not happen cannot pass.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const BUNDLE_DIRS = ['apps/web/.next', 'apps/api/dist', 'apps/worker/dist'];
export const BANNED = 'web-ifc';
/** Build leftovers that are never shipped. */
const SKIP = new Set(['cache', 'trace', 'dev']);

/** The files under `dir` that ship, and those among them that carry the banned package. */
export function scan(dir) {
  const files = [];
  const found = [];
  const walk = (at) => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      if (SKIP.has(entry.name)) continue;
      const path = join(at, entry.name);
      if (entry.isDirectory()) {
        walk(path);
        continue;
      }
      // Linked packages of the standalone server are checked by name.
      if (path.includes(`node_modules/${BANNED}`) || entry.name.startsWith(BANNED)) {
        files.push(path);
        found.push(path);
        continue;
      }
      if (!entry.isFile()) continue;
      files.push(path);
      if (readFileSync(path).includes(BANNED)) found.push(path);
    }
  };
  walk(dir);
  return { files, found };
}

export function check(dirs) {
  const problems = [];
  let count = 0;
  for (const dir of dirs) {
    const r = existsSync(dir) ? scan(dir) : { files: [], found: [] };
    if (r.files.length === 0) problems.push(`${dir}: nothing built to check`);
    count += r.files.length;
    problems.push(...r.found.map((f) => `${f}: carries ${BANNED}`));
  }
  return { count, problems };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const dirs = process.argv.slice(2);
  const { count, problems } = check(dirs.length ? dirs : BUNDLE_DIRS);
  for (const p of problems) console.error(p);
  console.log(`${count} bundle files checked, ${problems.length} problems`);
  process.exit(problems.length ? 1 : 0);
}
