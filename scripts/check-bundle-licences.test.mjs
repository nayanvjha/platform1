import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { check } from './check-bundle-licences.mjs';

const root = mkdtempSync(join(tmpdir(), 'bundles-'));
after(() => rmSync(root, { recursive: true, force: true }));
const bundle = (name, files) => {
  const dir = join(root, name);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, '..'), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
};

describe('check-bundle-licences (PS-04 AC-7)', () => {
  it('passes a clean bundle and counts its files', () => {
    const dir = bundle('clean', { 'a.js': 'const a = 1;', 'chunks/b.js': 'export {}' });
    assert.deepEqual(check([dir]), { count: 2, problems: [] });
  });

  it('names a file that carries the package, by content or by file name', () => {
    const dir = bundle('dirty', {
      'chunks/a.js': 'require("web-ifc")',
      'static/web-ifc.wasm': '\0asm',
    });
    assert.equal(check([dir]).problems.length, 2);
  });

  it('fails when a build is missing or empty, and ignores the build cache', () => {
    assert.equal(check([join(root, 'absent')]).problems.length, 1);
    const dir = bundle('cached', { 'cache/a.js': 'web-ifc' });
    assert.equal(check([dir]).problems.length, 1);
    assert.match(check([dir]).problems[0], /nothing built/);
  });
});
