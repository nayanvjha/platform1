// Shared by the source checks: the files under a folder (tests and fixtures left out) and the words
// each one can put on a screen (string literals and JSX text, never comments or import paths).
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

export const ts = createRequire(import.meta.url)('typescript');
const root = new URL('../../', import.meta.url);

/** One argument only, so it can be given to `flatMap` as it is. */
export const sources = (dir) => sourcesIn(root, dir);

/** `base` is the folder `dir` is in: this repository, or a test's own copy of it. */
export function sourcesIn(base, dir) {
  const out = [];
  for (const e of readdirSync(new URL(dir, base), { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (!/^(node_modules|dist|\.next|__tests__|testing)$/.test(e.name))
        out.push(...sourcesIn(base, `${dir}${e.name}/`));
    } else if (/\.tsx?$/.test(e.name) && !/\.test\.|\.d\.ts$|fixtures/.test(e.name)) {
      const path = dir + e.name;
      out.push({ path, text: readFileSync(new URL(path, base), 'utf8') });
    }
  }
  return out;
}

export function parse(file, text) {
  const kind = file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
}

export function words(file, text) {
  const out = [];
  const visit = (n) => {
    if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) return;
    if (ts.isStringLiteralLike(n) || ts.isJsxText(n) || ts.isTemplateLiteralToken(n))
      out.push(n.text.replace(/\s+/g, ' ').trim());
    ts.forEachChild(n, visit);
  };
  visit(parse(file, text));
  return out;
}
