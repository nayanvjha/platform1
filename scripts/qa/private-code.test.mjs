import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { privateCode, repositoryFiles } from './private-code.mjs';

const file = (path, text = '') => ({ path, read: () => text });

test('nothing of the private room service is in this repository', () => {
  const root = resolve(fileURLToPath(import.meta.url), '../../..');
  assert.deepEqual(privateCode(repositoryFiles(root)), []);
});

test('it finds a private file, an import, a dependency, and a key in a page', () => {
  const found = privateCode([
    file('packages/intelligence/src/core.ts'),
    file('apps/engine/package.json', '{}'),
    file('apps/web/src/a.ts', "import { x } from '@tatva/intelligence';"),
    file('apps/api/package.json', '{"dependencies":{"@tatva/engine":"workspace:*"}}'),
    file('apps/web/src/b.ts', 'process.env.ROOM_ENGINE_KEY'),
    file('apps/api/src/config/env.ts', 'ROOM_ENGINE_KEY'),
    file('apps/web/e2e/real-api/stack.ts', 'ROOM_ENGINE_KEY'),
    file('apps/web/src/c.ts', "import { room } from '@tatva/contracts';"),
  ]);
  assert.equal(found.length, 5);
});
