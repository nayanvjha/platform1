// This repository is public. Tatva's room service is not: how a room is designed, changed, checked
// and priced lives in a private repository, and is asked for over the network with a key. This check
// fails when a file, an import or a dependency of that service turns up here.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const SELF = /^scripts\/qa\/private-code(\.test)?\.mjs$/;
const PRIVATE_PATHS = /^(packages\/intelligence|apps\/(engine|intelligence))\//;
const PRIVATE_NAMES = /@tatva\/(intelligence|engine)\b|tatva-intelligence\/(packages|apps)\//;
/** The address and key of the service belong to the servers alone, never to a page or the phone app. Tests are not shipped. */
const SERVER_ONLY = /ROOM_ENGINE_(URL|KEY)/;
const BROWSER =
  /^(apps\/(web|mobile)|packages\/(ui-web|contracts|core))\/(?!.*(\.test\.|\/?e2e\/))/;
const TEXT = /\.(ts|tsx|js|mjs|cjs|json|ya?ml|sql|css|toml)$/;

/** @param {{ path: string, read: () => string }[]} files */
export function privateCode(files) {
  const found = [];
  for (const f of files) {
    if (SELF.test(f.path)) continue;
    if (PRIVATE_PATHS.test(f.path)) found.push(`${f.path}: belongs in the private repository`);
    if (!TEXT.test(f.path)) continue;
    const text = f.read();
    if (PRIVATE_NAMES.test(text)) found.push(`${f.path}: uses the private room service as code`);
    if (BROWSER.test(f.path) && SERVER_ONLY.test(text))
      found.push(`${f.path}: names the address or key of the room service`);
  }
  return found;
}

export function repositoryFiles(root) {
  return execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: root,
    maxBuffer: 1 << 28,
  })
    .toString()
    .split('\0')
    .filter(Boolean)
    .map((path) => ({
      path,
      read: () => {
        try {
          return readFileSync(resolve(root, path), 'utf8');
        } catch {
          return ''; // deleted in the working tree
        }
      },
    }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const found = privateCode(repositoryFiles(resolve(fileURLToPath(import.meta.url), '../../..')));
  if (found.length) {
    console.error(found.join('\n'));
    process.exit(1);
  }
  console.log('No private code.');
}
