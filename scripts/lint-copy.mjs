#!/usr/bin/env node
// Copy lint (SMC-17, TATVA-DOCS/50 doc 19 "Open items resolved"). Scans the string literals in
// copy files and screen code a person reads, and fails on:
//   bare-ai      the word "AI" not preceded by "Tatva " (a named provider such as "Gemini" is
//                written without "AI"; code identifiers and server codes such as AI_DISABLED are
//                skipped);
//   dash         an em or en dash character;
//   rupee-figure a rupee amount typed into copy ("₹12,400", "Rs 500"). Prices rendered from data
//                (VerifiedPrice, estimate bands) are formatted by code and never appear as literals.
// It is a ratchet: scripts/lint-copy-baseline.json holds the hits on main when it was added, per
// file and rule. A count above the baseline fails; a count below it asks to lower the baseline.
// usage: node scripts/lint-copy.mjs [--update-baseline]
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const DIRS = ['apps/web/src', 'apps/mobile/src', 'packages/ui-web/src'];
const SKIP = [/\.test\.tsx?$/, /\/__tests__\//, /\/dev\//, /\/console\/\(app\)\/kit\//, /\.d\.ts$/];

export const RULES = [
  ['bare-ai', /(?<!Tatva )(?<![A-Za-z])AI(?![A-Za-z_])/],
  ['dash', /[–—]/],
  ['rupee-figure', /(₹|\bRs\.? ?)\s?\d/],
];

/** String literals of one source text: '...', "..." and template text outside ${...}. */
export function literals(source) {
  const out = [];
  const re = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g;
  let m;
  while ((m = re.exec(source))) {
    let s = m[1] ?? m[2] ?? m[3] ?? '';
    if (m[3] !== undefined) s = s.replace(/\$\{[^}]*\}/g, ' ');
    // JSX text between tags is a person-read literal too, but imports and keys are not copy.
    out.push(s);
  }
  for (const t of source.matchAll(/>([^<>{}\n]*[A-Za-z][^<>{}\n]*)</g)) out.push(t[1]);
  return out;
}

/** Hits per rule for one source text. */
export function scan(source) {
  const counts = {};
  for (const lit of literals(source)) {
    if (/^(@|\.{0,2}\/|[a-z0-9_.-]+$)/.test(lit)) continue; // paths, imports, ids
    for (const [rule, re] of RULES) if (re.test(lit)) counts[rule] = (counts[rule] ?? 0) + 1;
  }
  return counts;
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(tsx?)$/.test(name)) out.push(path);
  }
  return out;
}

export function collect(root = ROOT) {
  const hits = {};
  for (const d of DIRS) {
    for (const file of walk(join(root, d))) {
      const rel = relative(root, file);
      if (SKIP.some((re) => re.test(rel))) continue;
      const counts = scan(readFileSync(file, 'utf8'));
      for (const [rule, n] of Object.entries(counts)) hits[`${rel}::${rule}`] = n;
    }
  }
  return hits;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const baselinePath = join(ROOT, 'scripts', 'lint-copy-baseline.json');
  const hits = collect();
  if (process.argv.includes('--update-baseline')) {
    const sorted = Object.fromEntries(Object.entries(hits).sort(([a], [b]) => a.localeCompare(b)));
    writeFileSync(baselinePath, JSON.stringify(sorted, null, 2) + '\n');
    console.log(`copy lint: baseline written (${Object.keys(sorted).length} file and rule pairs)`);
    process.exit(0);
  }
  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  let problems = 0;
  let lower = 0;
  for (const [key, n] of Object.entries(hits)) {
    const allowed = baseline[key] ?? 0;
    if (n > allowed) {
      problems += 1;
      const [file, rule] = key.split('::');
      console.error(`${file} [${rule}] ${n} hit(s), baseline ${allowed}`);
    } else if (n < allowed) lower += 1;
  }
  for (const key of Object.keys(baseline)) if (!(key in hits)) lower += 1;
  if (problems) {
    console.error(
      `\n${problems} copy lint problem(s): say "Tatva AI", no em or en dashes, and no rupee figure typed into copy (render VerifiedPrice or a band instead).`,
    );
    process.exit(1);
  }
  console.log(
    `copy lint: clean${lower ? ` (${lower} entries are below the baseline: run with --update-baseline to ratchet down)` : ''}`,
  );
}
