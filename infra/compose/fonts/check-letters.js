// Run while the image is built: it fails the build when a server picture would show boxes instead of
// letters. A missing letter is always the same empty box (or nothing), so different words of one
// length are drawn and must look different from each other and from a letter no font has.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- run by node in the image
const sharp = require('sharp');

const drawn = async (word) => {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="80">` +
    `<rect width="400" height="80" fill="#fff"/><text x="10" y="52" font-size="40" ` +
    `font-family="'IBM Plex Sans', 'Helvetica Neue', Arial, sans-serif">${word}</text></svg>`;
  const pixels = await sharp(Buffer.from(svg)).greyscale().raw().toBuffer();
  return { ink: pixels.filter((v) => v < 128).length, key: pixels.toString('base64') };
};

(async () => {
  const seen = new Map();
  for (const word of ['\uE0F1', 'H', 'O', '7', '\u20B9', '\u0915', '\u092E']) {
    const { ink, key } = await drawn(word);
    const code = `U+${word.codePointAt(0).toString(16)}`;
    if (code !== 'U+e0f1' && ink < 40) throw new Error(`${code} draws nothing`);
    if (seen.has(key)) throw new Error(`${code} looks the same as ${seen.get(key)}: a box`);
    seen.set(key, code);
  }
  console.log('letters are drawn in server pictures');
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
