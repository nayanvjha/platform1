#!/usr/bin/env node
import { pathToFileURL } from 'node:url';
// QA-01: check an evidence folder before a result is filed.
// usage: node scripts/qa/check-evidence.mjs <ID> [--root <evidence root>]
// Checks: RESULT.md exists; every criterion row has a measured value and pass or fail; every file
// RESULT.md names exists; screenshot names match NN-name.png; no file above the cap; no secret-like
// text in any text file. Prints "pass" or the list of problems in words.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';

export const DEFAULT_ROOT = '/Volumes/WD GREEN/Tatva/TATVA-MVP-EXPERIENCE/EVIDENCE';
export const CAP_BYTES = { '.mp4': 60 * 1024 * 1024, default: 10 * 1024 * 1024 };
export const SHOT_NAME = /^\d{2}[a-z]?-[a-z0-9][a-z0-9-]*\.png$/;
const TEXT_EXT = new Set(['.md', '.txt', '.csv', '.json', '.log', '.yaml', '.yml']);
export const SECRET_PATTERNS = [
  /\b(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/, // payment keys
  /\bsk-[A-Za-z0-9_-]{20,}/, // model provider keys
  /\bAKIA[0-9A-Z]{16}\b/, // cloud access keys
  /\bgh[pousr]_[A-Za-z0-9]{30,}/, // GitHub tokens
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, // JWTs
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /^\s*[A-Z][A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|API_KEY|PRIVATE_KEY)\s*=\s*\S{6,}/m, // .env lines
];

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)).map((p) => join(e.name, p)) : [e.name],
  );
}

/** Rows of the criteria table: | id | threshold | measured | how | result |. */
export function criteriaRows(md) {
  const at = md.search(/^#+\s*Criteria/im);
  if (at < 0) return null;
  const rows = [];
  for (const line of md.slice(at).split('\n').slice(1)) {
    if (/^#+\s/.test(line)) break;
    if (!line.trim().startsWith('|')) continue;
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((c) => c.trim());
    if (cells.every((c) => /^:?-+:?$/.test(c)) || /^criterion/i.test(cells[0] ?? '')) continue;
    rows.push(cells);
  }
  return rows;
}

export function checkEvidence(dir) {
  const problems = [];
  if (!existsSync(dir)) return [`no evidence folder at ${dir}`];
  const files = walk(dir);
  const resultPath = join(dir, 'RESULT.md');
  if (!existsSync(resultPath)) problems.push('RESULT.md is missing');
  else {
    const md = readFileSync(resultPath, 'utf8');
    const rows = criteriaRows(md);
    if (!rows || rows.length === 0) problems.push('RESULT.md has no "Criteria" table with rows');
    else
      rows.forEach((r) => {
        const [id, threshold, measured, how, result] = r;
        if (r.length < 5) return problems.push(`criterion ${id || '?'}: the row needs 5 cells`);
        if (!id || !threshold || !measured || !how || /^(tbd|todo|\?|-)$/i.test(measured))
          problems.push(`criterion ${id || '?'}: a cell is empty or TBD`);
        if (!/^(pass|fail|blocked|n\/a)\b/i.test(result ?? ''))
          problems.push(`criterion ${id}: result must be pass, fail, blocked or n/a`);
      });
    for (const m of md.matchAll(/`([^`\s]+\.(?:png|mp4|txt|csv|json|log))`/g))
      if (!existsSync(join(dir, m[1])))
        problems.push(`RESULT.md names ${m[1]}, which is not in the folder`);
    for (const k of ['Commit', 'PR', 'Device'])
      if (!new RegExp(`^\\s*[-*]?\\s*\\**${k}\\**\\s*:`, 'mi').test(md))
        problems.push(`RESULT.md has no "${k}:" line`);
  }
  for (const f of files) {
    const p = join(dir, f);
    const ext = extname(f).toLowerCase();
    const name = f.split('/').pop();
    if (ext === '.png' && !SHOT_NAME.test(name))
      problems.push(`screenshot name ${f} does not match NN-name.png`);
    const cap = CAP_BYTES[ext] ?? CAP_BYTES.default;
    if (statSync(p).size > cap)
      problems.push(`${f} is larger than ${Math.round(cap / 1048576)} MB`);
    if (/^\.env/.test(name)) problems.push(`${f} looks like an environment file`);
    if (TEXT_EXT.has(ext)) {
      const text = readFileSync(p, 'utf8');
      for (const re of SECRET_PATTERNS)
        if (re.test(text))
          problems.push(`${f} holds secret-like text (${re.source.slice(0, 24)}...)`);
    }
  }
  return problems;
}

function main(argv) {
  const id = argv.find((a) => !a.startsWith('--'));
  const i = argv.indexOf('--root');
  const root = i >= 0 ? argv[i + 1] : DEFAULT_ROOT;
  if (!id) {
    console.error('usage: node scripts/qa/check-evidence.mjs <ID> [--root <dir>]');
    process.exit(2);
  }
  const problems = checkEvidence(join(root, id));
  console.log(
    problems.length
      ? `${id}: ${problems.length} problem(s)\n  ${problems.join('\n  ')}`
      : `${id}: pass`,
  );
  process.exit(problems.length ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main(process.argv.slice(2));
