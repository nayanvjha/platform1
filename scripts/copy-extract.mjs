#!/usr/bin/env node
// UX-09 FR-8: a progress report, never a failure. For the twelve journey screens on the phone it
// lists the words a person reads that are still typed outside `localised({ en, hi })`, and counts
// the English words inside it that have no Hindi yet. Reads source only.
// usage: node scripts/copy-extract.mjs [--list | --json | --hindi]
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const SRC = join(ROOT, 'apps/mobile/src');

/** One path from first opening the app to a finished home, for both sides of a job. */
export const JOURNEY_SCREENS = {
  Welcome: 'app/welcome.tsx',
  'Sign in': 'app/sign-in/index.tsx',
  Home: 'app/(tabs)/home.tsx',
  // The Create tab opens this sheet; its own route only sends the person home.
  Create: 'components/nav/CreateSheet.tsx',
  'AI Room Designer': 'app/ai/designer.tsx',
  'Saved board': 'app/boards/[id]/index.tsx',
  'Find professionals': 'app/discover/results.tsx',
  'Professional profile': 'app/professionals/[slug]/index.tsx',
  'Ask for a consultation': 'app/messages/consultation/[slug].tsx',
  Conversation: 'app/messages/[id].tsx',
  'Quote builder': 'app/pro/quotes/index.tsx',
  Handover: 'app/record/[id]/handover.tsx',
};

const READ_ATTRIBUTES =
  /^(label|title|body|text|hint|placeholder|message|subtitle|description|accessibilityLabel|accessibilityHint|cta|action)$/;
const wordy = (s) => /[A-Za-z]{2}/.test(s) && /^[A-Z0-9"'“‘]/.test(s) && !/^[A-Z0-9_-]+$/.test(s);

const templateText = (n) =>
  ts.isTemplateExpression(n)
    ? n.head.text + n.templateSpans.map((s) => '…' + s.literal.text).join('')
    : n.text;
const isText = (n) => ts.isStringLiteralLike(n) || ts.isTemplateExpression(n);

function leaves(node, prefix = '') {
  if (!node) return [];
  if (
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isParenthesizedExpression(node)
  )
    return leaves(node.expression, prefix);
  if (!ts.isObjectLiteralExpression(node)) return [prefix];
  return node.properties.flatMap((p) =>
    p.name ? leaves(p.initializer ?? null, `${prefix}.${p.name.getText()}`) : [],
  );
}

/** What one source file says: words outside the catalogue, and catalogue keys with no Hindi. */
export function scanSource(source, name = 'x.tsx') {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const outside = [];
  let english = 0;
  let noHindi = 0;
  const say = (node, text) => {
    const t = text.replace(/\s+/g, ' ').trim();
    if (wordy(t))
      outside.push({ line: file.getLineAndCharacterOfPosition(node.getStart()).line + 1, text: t });
  };
  const visit = (n) => {
    if (ts.isImportDeclaration(n) || ts.isTypeNode(n)) return;
    if (ts.isCallExpression(n) && n.expression.getText() === 'localised') {
      const table = n.arguments[0];
      if (table && ts.isObjectLiteralExpression(table)) {
        const get = (k) => table.properties.find((p) => p.name?.getText() === k)?.initializer;
        const en = leaves(get('en'));
        const hi = new Set(leaves(get('hi')));
        english += en.length;
        noHindi += en.filter((k) => !hi.has(k)).length;
      }
      return;
    }
    if (ts.isJsxText(n)) say(n, n.text);
    else if (ts.isJsxAttribute(n)) {
      const v = n.initializer;
      const inner = v && ts.isJsxExpression(v) ? v.expression : v;
      if (inner && isText(inner)) {
        if (READ_ATTRIBUTES.test(n.name.getText())) say(inner, templateText(inner));
        return;
      }
    } else if (isText(n)) {
      const t = templateText(n);
      // A sentence or a phrase; single words are too often ids, so only a label position counts.
      const key = ts.isPropertyAssignment(n.parent) ? n.parent.name.getText() : '';
      if (/\s/.test(t.trim()) || READ_ATTRIBUTES.test(key)) say(n, t);
      if (!ts.isTemplateExpression(n)) return;
    }
    ts.forEachChild(n, visit);
  };
  visit(file);
  return { outside, english, noHindi };
}

/** UX-09 FR-4: where the Hindi words of the five shared parts of the catalogue are kept. */
export const HINDI_PARTS = {
  'nav and create': ['components/nav/shell-copy.ts', 'components/nav/tab-words.ts'],
  home: [
    'components/home/DescribeRoomField.tsx',
    'components/home/HomeBlocks.tsx',
    'components/home/ProfessionalMore.tsx',
    'components/home/StartChooser.tsx',
  ],
  states: [
    'components/states/state-copy.ts',
    'components/NotAvailable.tsx',
    'components/NotSetUp.tsx',
  ],
  labels: ['../../../packages/contracts/src/labels.ts'],
};

/** Hindi entries in one source: every string or template written in Devanagari. */
export function hindiEntries(source, name = 'x.tsx') {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let n = 0;
  const visit = (node) => {
    if (isText(node) && /[\u0900-\u097F]/.test(templateText(node))) n += 1;
    else ts.forEachChild(node, visit);
  };
  visit(file);
  return n;
}

export const hindiCount = () =>
  Object.fromEntries(
    Object.entries(HINDI_PARTS).map(([part, files]) => [
      part,
      files.reduce((n, f) => n + hindiEntries(readFileSync(join(SRC, f), 'utf8'), f), 0),
    ]),
  );

function resolve(from, spec) {
  const base = spec.startsWith('@/')
    ? join(SRC, spec.slice(2))
    : spec.startsWith('.')
      ? join(dirname(from), spec)
      : null;
  if (!base) return null;
  for (const p of [`${base}.tsx`, `${base}.ts`, join(base, 'index.tsx'), join(base, 'index.ts')])
    if (existsSync(p) && statSync(p).isFile()) return p;
  return null;
}

/** The route file, the feature files it draws, and theirs: shared kit parts are left out. */
export function filesOf(route) {
  const start = join(SRC, route);
  const seen = new Set([start]);
  let edge = [start];
  for (let depth = 0; depth < 2; depth += 1) {
    const next = [];
    for (const f of edge)
      for (const m of readFileSync(f, 'utf8').matchAll(/from '([^']+)'/g)) {
        const p = resolve(f, m[1]);
        if (!p || seen.has(p) || /\.test\./.test(p)) continue;
        if (!/^components\/[^/]+\/|^app\//.test(relative(SRC, p))) continue;
        seen.add(p);
        next.push(p);
      }
    edge = next;
  }
  return [...seen];
}

export function report() {
  return Object.entries(JOURNEY_SCREENS).map(([screen, route]) => {
    const files = filesOf(route).map((f) => ({
      file: relative(ROOT, f),
      ...scanSource(readFileSync(f, 'utf8'), f),
    }));
    const sum = (k) => files.reduce((n, f) => n + f[k], 0);
    return {
      screen,
      files: files.length,
      outside: files.flatMap((f) => f.outside.map((o) => ({ file: f.file, ...o }))),
      english: sum('english'),
      noHindi: sum('noHindi'),
    };
  });
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const rows = report();
  if (process.argv.includes('--hindi')) console.log(hindiCount());
  else if (process.argv.includes('--json')) console.log(JSON.stringify(rows, null, 2));
  else {
    console.log(
      '| Screen | Files | Words outside the catalogue | In it, English | In it, no Hindi |',
    );
    console.log('|---|---|---|---|---|');
    for (const r of rows)
      console.log(
        `| ${r.screen} | ${r.files} | ${r.outside.length} | ${r.english} | ${r.noHindi} |`,
      );
    if (process.argv.includes('--list'))
      for (const r of rows) {
        console.log(`\n${r.screen}`);
        for (const o of r.outside) console.log(`  ${o.file}:${o.line}  ${o.text}`);
      }
  }
}
