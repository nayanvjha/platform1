import fs from 'node:fs';
import path from 'node:path';

/**
 * PT-09 AC-7: the community has no comment box, reaction or chat. A question about one photo goes to
 * its professional; board comments live with the board. The folders are read whole, so a new screen
 * is covered without being listed.
 */
const ROOT = path.join(__dirname, '..');
const DIRS = ['community', 'ideas'];
const WORDS =
  /['"`>][^'"`<\n]*\b(add a comment|write a comment|comments|leave a comment|react to|reactions?|likes|group chat|chat room|join the chat)\b/i;
/** "Like" as a whole label or a count; "what you like" in a sentence is not a button. */
const LIKE = /['"`>]\s*(like|liked|unlike|\{[^}]*\}\s*likes?)\s*['"`<]/i;
const PARTS = /\b(CommentBox|CommentList|CommentThread|ReactionBar|LikeButton|ChatRoom)\b/;

const files = (dir: string): string[] =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory()
        ? files(path.join(dir, e.name))
        : /\.tsx?$/.test(e.name) && !/\.test\.|fixtures/.test(e.name)
          ? [path.join(dir, e.name)]
          : [],
    );
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

it('has no comment, reaction or chat surface', () => {
  const all = DIRS.flatMap((d) => files(path.join(ROOT, d)));
  expect(all.length).toBeGreaterThan(30);
  const found = all.flatMap((f) => {
    const s = code(fs.readFileSync(f, 'utf8'));
    const hit = PARTS.exec(s) ?? LIKE.exec(s) ?? WORDS.exec(s);
    return hit ? [`${path.relative(ROOT, f)}: ${hit[0].trim()}`] : [];
  });
  expect(found).toEqual([]);
});

it('would notice one', () => {
  const seen = (s: string) => LIKE.test(s) || WORDS.test(s) || PARTS.test(s);
  for (const s of [
    `<Button label="Like" />`,
    `<T>Liked</T>`,
    '`{n} likes`',
    `'12 likes'`,
    `'Add a comment'`,
    `<LikeButton />`,
  ])
    expect([s, seen(s)]).toEqual([s, true]);
  for (const s of [`'Save what you like'`, `'Pick rooms and styles you like'`])
    expect([s, seen(s)]).toEqual([s, false]);
});
