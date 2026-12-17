/**
 * A tampered copy of a signed list cursor (`body "." base64url(HMAC)`), for tests that expect
 * 400 INVALID_CURSOR. It changes the first character of the signature, which carries six full
 * bits of the first byte, so the decoded signature always differs. Changing the last characters
 * instead is not safe: the final base64url character of a 32-byte signature carries only four
 * real bits, so about one run in 1,024 the "forged" cursor decoded to the true signature and was
 * rightly accepted (main CI on ec311e61, 17 Dec 2026).
 */
export function forgeCursor(cursor: string): string {
  const at = cursor.indexOf('.') + 1;
  if (at <= 0 || at >= cursor.length) throw new Error('not a signed cursor');
  const swapped = cursor[at] === 'A' ? 'B' : 'A';
  return `${cursor.slice(0, at)}${swapped}${cursor.slice(at + 1)}`;
}
