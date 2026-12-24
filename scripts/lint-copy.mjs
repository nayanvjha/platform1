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
import ts from 'typescript';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const DIRS = ['apps/web/src', 'apps/mobile/src', 'packages/ui-web/src'];
const SKIP = [/\.test\.tsx?$/, /\/__tests__\//, /\/dev\//, /\/console\/\(app\)\/kit\//, /\.d\.ts$/];

export const RULES = [
  ['bare-ai', /(?<!Tatva )(?<![A-Za-z])AI(?![A-Za-z_])/],
  ['dash', /[–—]/],
  ['rupee-figure', /(₹|\bRs\.? ?)\s?\d/],
];

const parse = (source, name = 'x.tsx') =>
  ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

const templateText = (n) =>
  ts.isTemplateExpression(n)
    ? [n.head.text, ...n.templateSpans.map((t) => t.literal.text)].join(' ')
    : n.text;

/** The words of one source text: string literals, template text and JSX text. Never comments. */
export function literals(source) {
  const out = [];
  const visit = (n) => {
    if (ts.isStringLiteralLike(n) || ts.isTemplateExpression(n)) out.push(templateText(n));
    else if (ts.isJsxText(n) && n.text.trim()) out.push(n.text.trim());
    ts.forEachChild(n, visit);
  };
  visit(parse(source));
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

// ---- UX-09 AC-1: the catalogue itself, held at zero (no baseline) -------------------------------

/**
 * Words that say "AI" and are right to: another company's or an unnamed tool's AI, never Tatva's
 * assistant, and legal text about AI in general. Exact strings only, so a reworded one fails again.
 */
export const BARE_AI_ALLOWED = new Set([
  // D-P8-42 and D-P8-85: the professional declares how their own photo was made, with any tool.
  'AI-edited',
  'Edited or created with AI',
  'AI से एडिट किया या बनाया गया',
  'Edited or created with AI, as declared by the professional',
  // A third party's AI, and the provider behind it.
  'Your photos and words may be processed outside India by an outside AI service chosen by Tatva.',
  'An outside AI service chosen by Tatva. Legal text is being finalised; this is a test version.',
  // Preview builds only: the state gallery's trigger names a missing third-party key.
  'On, but no AI provider key (D-EC-02)',
  // A component id from the design sheets (69.20), not words anyone reads.
  'AI.tag',
]);

const CATALOGUE_DIRS = ['apps/web/src', 'apps/mobile/src', 'packages/contracts/src'];
const isCatalogue = (rel, source) =>
  !/\/console\/|\/openapi\//.test(rel) &&
  (/(^|\/|-)copy\.tsx?$|Copy\.tsx?$/.test(rel) ||
    /^packages\/contracts\/src\/(labels|ai-label|project-words|quote-words)\.ts$/.test(rel) ||
    /\blocalised\(/.test(source));

const bare = (node) => {
  let n = node;
  while (
    n &&
    (ts.isAsExpression(n) || ts.isSatisfiesExpression(n) || ts.isParenthesizedExpression(n))
  )
    n = n.expression;
  return n;
};

/** What one entry asks to be filled in: `{name}` words, or the arguments a function uses. */
function placeholders(node) {
  if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
    const used = new Set();
    const visit = (n) => {
      if (ts.isIdentifier(n)) used.add(n.text);
      ts.forEachChild(n, visit);
    };
    visit(node.body);
    return node.parameters
      .map((p, i) => (used.has(p.name.getText()) ? `argument ${i + 1}` : null))
      .filter(Boolean)
      .join(', ');
  }
  if (!ts.isStringLiteralLike(node)) return null;
  return [...node.text.matchAll(/\{\w+\}/g)]
    .map((m) => m[0])
    .sort()
    .join(', ');
}

/**
 * English and Hindi side by side: every `localised({ en, hi })` call and every `X` with `X_HI` in
 * one file. Returns how many pairs were compared and those whose placeholders differ.
 */
export function placeholderCheck(source, name = 'x.tsx') {
  const file = parse(source, name);
  const consts = new Map();
  const tables = [];
  const visit = (n) => {
    if (ts.isVariableDeclaration(n) && n.initializer)
      consts.set(n.name.getText(), bare(n.initializer));
    if (ts.isCallExpression(n) && n.expression.getText() === 'localised') {
      const table = n.arguments[0];
      const get = (k) =>
        table?.properties?.find((p) => p.name?.getText() === k && p.initializer)?.initializer;
      if (get('en') && get('hi')) tables.push([get('en'), get('hi')]);
    }
    ts.forEachChild(n, visit);
  };
  visit(file);
  for (const [key, value] of consts)
    if (key.endsWith('_HI') && consts.has(key.slice(0, -3)))
      tables.push([consts.get(key.slice(0, -3)), value]);

  let compared = 0;
  const mismatched = [];
  const resolve = (n) => {
    const b = bare(n);
    return b && ts.isIdentifier(b) ? (consts.get(b.text) ?? b) : b;
  };
  const walkPair = (enNode, hiNode, path) => {
    const en = resolve(enNode);
    const hi = resolve(hiNode);
    if (!en || !hi) return;
    if (ts.isObjectLiteralExpression(en) && ts.isObjectLiteralExpression(hi)) {
      for (const p of hi.properties) {
        if (!p.name) continue; // a spread is compared where it is defined
        const twin = en.properties.find((q) => q.name?.getText() === p.name.getText());
        if (twin?.initializer)
          walkPair(twin.initializer, p.initializer, `${path}.${p.name.getText()}`);
      }
      return;
    }
    const a = placeholders(en);
    const b = placeholders(hi);
    if (a === null || b === null) return;
    compared += 1;
    if (a !== b) mismatched.push({ key: path.slice(1), en: a, hi: b });
  };
  for (const [en, hi] of tables) walkPair(en, hi, '');
  return { compared, mismatched };
}

export function catalogue(root = ROOT) {
  const out = { files: 0, compared: 0, problems: [] };
  for (const d of CATALOGUE_DIRS) {
    for (const file of walk(join(root, d))) {
      const rel = relative(root, file);
      if (SKIP.some((re) => re.test(rel))) continue;
      const source = readFileSync(file, 'utf8');
      if (!isCatalogue(rel, source)) continue;
      out.files += 1;
      for (const lit of literals(source)) {
        if (/^(@|\.{0,2}\/|[a-z0-9_.-]+$)/.test(lit)) continue;
        if (RULES[0][1].test(lit) && !BARE_AI_ALLOWED.has(lit.trim()))
          out.problems.push(`${rel} [bare-ai] ${lit}`);
        if (RULES[1][1].test(lit)) out.problems.push(`${rel} [dash] ${lit}`);
      }
      const { compared, mismatched } = placeholderCheck(source, rel);
      out.compared += compared;
      for (const m of mismatched)
        out.problems.push(`${rel} [placeholder] ${m.key}: en {${m.en}} hi {${m.hi}}`);
    }
  }
  return out;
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
  const entries = catalogue();
  for (const p of entries.problems) console.error(p);
  problems += entries.problems.length;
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
