/**
 * The phone numbers an answer gives away. `known` are the real numbers of the test's own people,
 * found anywhere, in any spacing. Anything else shaped like an Indian mobile number counts only
 * when it stands on its own: an id or a signature may hold twelve digits in a row by chance, which
 * failed CI on 17 Dec 2026 (`/\+?91\d{10}/` against a whole answer).
 */
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const WITH_PLUS = /(?:\+|%2B)\d[\d -]{8,}\d/gi;
const ON_ITS_OWN =
  /(?<![0-9A-Za-z])(?:91[ -]?\d{5}[ -]?\d{5}|0?[6-9]\d{4}[ -]?\d{5})(?![0-9A-Za-z])/g;

export function phonesIn(answer: unknown, known: readonly string[] = []): string[] {
  const text = JSON.stringify(answer);
  const close = text.replace(/(?<=\d)[ -](?=\d)/g, '');
  const own = known
    .map((n) => n.replace(/\D/g, '').slice(-10))
    .filter((n) => n.length === 10 && (text.includes(n) || close.includes(n)));
  const rest = text.replace(UUID, '');
  return [...own, ...(rest.match(WITH_PLUS) ?? []), ...(rest.match(ON_ITS_OWN) ?? [])];
}
