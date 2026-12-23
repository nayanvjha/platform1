/**
 * MB-02: a short plain name for a colour, so a swatch says "Teak" and not "Contemporary Indian 2".
 * The names are the ones the starter templates use (seed 488); any other colour takes the name of
 * the nearest, or its own code when none is near. Every name fits one line of a small swatch.
 */
const NAMES: readonly (readonly [hex: string, name: string])[] = [
  ['#ffffff', 'White'],
  ['#d6b98f', 'Pale oak'],
  ['#6f8fa6', 'Dusty blue'],
  ['#e8b9a6', 'Soft blush'],
  ['#f3eee5', 'Ivory'],
  ['#a9825f', 'Teak'],
  ['#c5903f', 'Brass'],
  ['#3b5e58', 'Deep teal'],
  ['#fbfbfa', 'Soft white'],
  ['#b3b7bb', 'Light grey'],
  ['#6c7075', 'Mid grey'],
  ['#26292c', 'Charcoal'],
  ['#f6efe0', 'Cream'],
  ['#c2410c', 'Burnt orange'],
  ['#0f6b6b', 'Peacock'],
  ['#e0a526', 'Marigold'],
  ['#b9b3a9', 'Concrete'],
  ['#3e4246', 'Graphite'],
  ['#1c1c1c', 'Black'],
  ['#8c4f2f', 'Rust'],
  ['#b8862b', 'Mustard'],
  ['#7f8a3a', 'Olive'],
  ['#2d6f8e', 'Teal blue'],
  ['#5b3a22', 'Walnut'],
  ['#e9dfcf', 'Oat'],
  ['#b9a184', 'Light wood'],
  ['#55604a', 'Moss'],
  ['#2c2a25', 'Ink'],
  ['#f1efe6', 'Off white'],
  ['#a9b88f', 'Sage'],
  ['#4f7b4a', 'Leaf green'],
  ['#c8a47e', 'Cane'],
  ['#0f3d3a', 'Emerald'],
  ['#c9a24a', 'Gold'],
  ['#7a1f3d', 'Burgundy'],
  ['#111111', 'Jet black'],
  ['#efe7da', 'Linen'],
  ['#c8b8a2', 'Taupe'],
  ['#8f9ea8', 'Blue grey'],
  ['#5c4f45', 'Umber'],
  ['#8e1b1b', 'Sindoor red'],
  ['#c7922f', 'Turmeric'],
  ['#1e4d3b', 'Temple green'],
  ['#d46a1f', 'Saffron'],
  // Common in photos, and in none of the templates.
  ['#a4cff5', 'Sky blue'],
  ['#d3e3ee', 'Pale blue'],
  ['#2f58a8', 'Blue'],
  ['#1f2f4f', 'Navy'],
  ['#b9aed6', 'Lavender'],
  ['#5e3a5c', 'Plum'],
  ['#dd94a8', 'Pink'],
  ['#c8322b', 'Red'],
  ['#f0dc6a', 'Yellow'],
  ['#bfdcc6', 'Mint'],
  ['#a3c96a', 'Light green'],
];

/** Further than this from every name, a colour is called by its own code, never by a wrong name. */
const TOO_FAR = 70 ** 2;

const rgb = (hex: string): [number, number, number] => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];

/** Distance as the eye weighs it ("redmean"); 0 for the same colour. */
function far(a: string, b: string): number {
  const [r1, g1, b1] = rgb(a);
  const [r2, g2, b2] = rgb(b);
  const mean = (r1 + r2) / 2;
  return (
    (2 + mean / 256) * (r1 - r2) ** 2 +
    4 * (g1 - g2) ** 2 +
    (2 + (255 - mean) / 256) * (b1 - b2) ** 2
  );
}

/** One name for each colour, in order; two colours side by side never share a name. */
export function colourNames(hexes: readonly string[]): string[] {
  const used = new Set<string>();
  return hexes.map((raw) => {
    const hex = raw.toLowerCase();
    if (!/^#[0-9a-f]{6}$/.test(hex)) return raw;
    const best = [...NAMES]
      .sort((a, b) => far(hex, a[0]) - far(hex, b[0]))
      .find(([, name]) => !used.has(name));
    if (!best || far(hex, best[0]) > TOO_FAR) return hex.toUpperCase();
    used.add(best[1]);
    return best[1];
  });
}
