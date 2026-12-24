import fs from 'node:fs';
import path from 'node:path';

/**
 * MB-05 AC-8: the moodboard's colour tools name colours, never a paint maker or a shade code. The
 * whole canvas folder is read, so a new file is covered without being listed here.
 */
const BRANDS =
  /asian paints|berger|nerolac|dulux|nippon paint|indigo paints|jotun|birla opus|apcolite/i;
const SHADE = /shade (code|no\.?|number)/i;
const ROOT = path.join(__dirname, '../components/canvas');

const files = (dir: string): string[] =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory()
        ? files(path.join(dir, e.name))
        : /\.tsx?$/.test(e.name) && !/\.test\./.test(e.name)
          ? [path.join(dir, e.name)]
          : [],
    );

it('names no paint brand and no shade code anywhere in the moodboard editor', () => {
  const all = files(ROOT);
  expect(all.length).toBeGreaterThan(20);
  const bad = all.filter((f) => {
    const text = fs.readFileSync(f, 'utf8');
    return BRANDS.test(text) || SHADE.test(text);
  });
  expect(bad.map((f) => path.relative(ROOT, f))).toEqual([]);
});
