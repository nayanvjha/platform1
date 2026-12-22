/**
 * UX-03 FR-7 (OX-9): finds raw hex colours and off-token radii in a line of source. New code uses
 * the semantic roles from `tatva-tokens.json` (`color.*`, `radius.*` on the phone, `var(--tv-*)`
 * on the web). A line that must keep a literal says why with `ux-allow-raw` in a comment.
 */
const HEX_BODY = '#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})';
/** A colour is the whole string (`'#7D5D2E'`) or a CSS value (`color: #fff;`), never a "#359" in prose. */
const HEX = new RegExp(`['"\`]${HEX_BODY}['"\`]|:\\s*${HEX_BODY}\\b\\s*[;,)]?\\s*$`);
/** A comment line (`//`, `*`, `/*`) is prose: issue and PR numbers such as "#359" live there. */
const COMMENT_LINE = /^\s*(?:\/\/|\*|\/\*)/;
/** `borderRadius: 12`, `borderTopLeftRadius: 8` (a literal number other than 0). */
const RN_RADIUS = /[bB]order(?:Top|Bottom)?(?:Left|Right)?Radius\s*:\s*(?!0\b)\d/;
/** `border-radius: 12px` (a literal length other than 0). */
const CSS_RADIUS = /border(?:-(?:top|bottom)-(?:left|right))?-radius\s*:\s*(?!0\b)[\d.]/;

export type RawFinding = { kind: 'colour' | 'radius'; text: string };

export function findRaw(line: string): RawFinding | null {
  if (line.includes('ux-allow-raw') || COMMENT_LINE.test(line)) return null;
  // A url fragment such as "#section" is not a colour: require the match to sit outside quotes
  // that look like a link target.
  const hex = HEX.exec(line);
  if (hex && !/(?:href|to|url)\s*[=(:]\s*['"`]?[^'"`]*#/.test(line)) {
    return { kind: 'colour', text: hex[0] };
  }
  const r = RN_RADIUS.exec(line) ?? CSS_RADIUS.exec(line);
  return r ? { kind: 'radius', text: r[0] } : null;
}

/** Source files the rule covers: product UI, not tests, tokens or generated output. */
export function isCheckedPath(path: string): boolean {
  if (!/^(apps\/(mobile|web)\/src|packages\/ui-web\/src)\//.test(path)) return false;
  if (!/\.(tsx?|css)$/.test(path)) return false;
  if (/\.(test|spec)\.[tj]sx?$/.test(path)) return false;
  if (/\/(theme|__tests__|__mocks__|e2e)\//.test(path)) return false;
  return true;
}
