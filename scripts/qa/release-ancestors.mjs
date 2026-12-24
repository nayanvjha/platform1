#!/usr/bin/env node
// QA-09 AC-6 (FR-5): is each MVP prompt's merged work inside the candidate commit? For every prompt
// row of the master tracker this looks up the merge commit of each pull request the row names, and
// asks git whether it is an ancestor of the candidate. It reads only; it chooses no candidate.
// A pull request whose work went in through a batch has no merge commit of its own, so its last commit
// counts too when the heads are given: gh pr list --state all --limit 500 --json number,headRefOid
// usage: node scripts/qa/release-ancestors.mjs <17-MASTER-PROMPT-TRACKER.md> <candidate commit> [heads.json]
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const PROMPT = /^(UX|HZ|PT|MB|AI|PS|INT|QA)-\d\d$/;

/** One entry per MVP prompt row: its id and the pull request numbers in its PR column. */
export function prompts(tracker) {
  return tracker
    .split('\n')
    .map((line) => line.split('|').map((c) => c.trim()))
    .filter((c) => PROMPT.test(c[1] ?? ''))
    .map((c) => ({
      id: c[1],
      prs: [...(c[10] ?? '').matchAll(/#(\d+)/g)].map((m) => Number(m[1])),
    }));
}

/**
 * Pull request number to merge commit, from GitHub's own merge subject or a batch branch's
 * `batch: merge #N`. Where several commits name one number, one inside the candidate wins.
 */
export function mergeCommits(logText, inside) {
  const merges = new Map();
  for (const line of logText.split('\n')) {
    const m = /^(\w+) (?:Merge pull request|batch: merge) #(\d+)\b/.exec(line);
    if (!m) continue;
    const had = merges.get(Number(m[2]));
    if (had === undefined || !inside(had)) merges.set(Number(m[2]), m[1]);
  }
  return merges;
}

/**
 * `merges` maps a pull request number to its merge commit (every branch); `inside` says whether a
 * commit is an ancestor of the candidate; `named` counts the candidate's commits that name a prompt.
 */
export function judge(rows, { merges, heads = new Map(), inside, named }) {
  return rows.map(({ id, prs }) => {
    const missing = prs.filter(
      (n) => ![merges.get(n), heads.get(n)].some((c) => c !== undefined && inside(c)),
    );
    const state =
      prs.length === 0
        ? 'no pull request recorded'
        : missing.length === 0
          ? 'all inside'
          : 'some not inside';
    return { id, state, prs: prs.length, missing, named: named(id) };
  });
}

export function main(argv, { log = console.log, cwd = process.cwd() } = {}) {
  const [trackerFile, candidate, headsFile] = argv;
  if (!trackerFile || !candidate) throw new Error('usage: <tracker.md> <candidate commit>');
  const git = (...args) =>
    execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const sha = git('rev-parse', '--verify', `${candidate}^{commit}`).trim();
  const ancestors = new Set(git('rev-list', sha).split('\n'));
  const merges = mergeCommits(git('log', '--all', '--merges', '--format=%H %s'), (commit) =>
    ancestors.has(commit),
  );
  const messages = git('log', sha, '--format=%s %b%x00').split('\0');
  const rows = judge(prompts(readFileSync(trackerFile, 'utf8')), {
    merges,
    heads: new Map(
      headsFile
        ? JSON.parse(readFileSync(headsFile, 'utf8')).map((p) => [p.number, p.headRefOid])
        : [],
    ),
    inside: (commit) => ancestors.has(commit),
    named: (id) => messages.filter((t) => new RegExp(`\\b${id}\\b`).test(t)).length,
  });
  log(`Candidate ${sha}`);
  log('prompt,state,pull requests named,not inside,commits naming the prompt');
  for (const r of rows)
    log(`${r.id},${r.state},${r.prs},${r.missing.map((n) => `#${n}`).join(' ')},${r.named}`);
  const done = rows.filter((r) => r.state === 'all inside').length;
  log(`${done} of ${rows.length} MVP prompts have every named pull request inside the candidate`);
  return done === rows.length ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exit(main(process.argv.slice(2)));
