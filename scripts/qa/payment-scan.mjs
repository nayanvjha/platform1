#!/usr/bin/env node
/**
 * QA-08 FR-8 (MK-8, QX-5): Tatva takes no money, so there must be 0 payment controls anywhere in the
 * phone app, the website and the API. Reads source only and needs nothing installed but TypeScript.
 *
 * Three things are read:
 *   - the words a screen can show: every string and JSX text of the phone, the website and the
 *     shared packages both draw from (never comments);
 *   - the names of components drawn, of packages imported and of files, which find a control whose
 *     words come from somewhere else, and a payment provider's own kit;
 *   - the API routes, from the list `route-coverage.test.ts` holds. CI compares that list with the
 *     running API, so a route cannot be left out of it.
 * Anything that speaks of payment must be a sentence in `ALLOWED`, which says why it is there.
 *
 * `payment-controls.test.mjs` is the narrower check of the quote and job screens.
 *
 *   node scripts/qa/payment-scan.mjs          prints what it found, exits 1 when a control is found
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse, sourcesIn, ts, words } from './source-words.mjs';

const repository = new URL('../../', import.meta.url);

/** Every folder whose words can reach a screen of the phone or the website. */
export const TREES = [
  'apps/mobile/src/',
  'apps/web/src/',
  'packages/ui-web/src/',
  'packages/contracts/src/',
  'packages/core/src/',
  'packages/design/src/',
];
/** Read by developers only: the API document, and the notes that explain each feature switch. */
const NOT_SHOWN = /^packages\/contracts\/src\/(openapi\/|feature-flags\.ts$)/;

export const ROUTES = 'apps/api/test/route-coverage.test.ts';

const TERMS =
  'pay|pays|paid|paying|payments?|payable|paywall|checkout|wallets?|invoices?|invoicing|billing|' +
  'refunds?|buy|purchases?|subscribe|subscriptions?|top ?up|upi|net ?banking|card number|' +
  'razorpay|stripe|cashfree|phonepe|paytm|payu|gpay|google pay|apple pay|storekit';
/** Hindi has no word boundary JavaScript understands, so its words are looked for anywhere. */
const HINDI = 'भुगतान|पेमेंट|वॉलेट|चेकआउट|इनवॉइस|खरीदें|ख़रीदें';
export const PAYMENT = new RegExp(`\\b(${TERMS})\\b|${HINDI}`, 'i');

/**
 * Words that name payment and offer none, under the reason they may stay. Each is the whole text as
 * the screen has it, so a changed sentence is read again by a person. One that no screen says any
 * more must be taken out.
 */
const REASONS = {
  'the ranking promise: nobody can pay for a place in a list': [
    'No one pays to appear higher.',
    'Our team checks professionals before they appear. Profiles marked Sample are examples. No one pays to appear higher.',
    'Professionals who match your trade and area come first. Then those with recent work. No one pays to appear higher.',
    'Tatva lists only verified professionals with a complete profile. No one pays to appear higher.',
    'Sorted by: style match, then budget match, then recent published work. No one pays to appear higher.',
    'In the app, the order of results follows a published rule. No one can pay to appear higher.',
    "Ideas show work only from professionals Tatva has verified. We show each project's main photo first, spread work across different professionals, and show newer work first. No one pays to appear higher, and saves never change the order.",
    'Ordered by your picks, then newest work. No one pays to appear in Ideas.',
    'Newest work first. No one pays to appear in Ideas.',
  ],
  'it says that Tatva takes no money': [
    'There are no paid plans yet. Nothing on Tatva asks for a payment.',
    'Tatva records this document; it does not handle payments.',
    'This records your approval. No payment is made in Tatva.',
    '. This records my choice in Tatva. It is not a payment and Tatva is not a party to any agreement.',
    'Prices are set by the professional. It is not an order and no payment is taken through it.',
    '[COUNSEL] Draft wording for counsel, not final. I approve this version of the plan for execution. I have read the check report and the professional review of this version. This approval is not a building approval, a structural sign-off, a contract, a quote or a payment.',
  ],
  "the professional's own words on a quote about how their client pays them, outside Tatva": [
    'How your client pays you, outside Tatva',
    'Payment terms',
    'Payment terms, written by',
    'Payment terms, written by {name}',
    // The name of that heading in the shared words, not something a person reads.
    'quote.doc.payment_terms',
    'Payment terms and notes',
    'Payment terms you both agreed',
    'Payment terms changed',
    'No payment terms were written.',
    'Fix the payment terms to send',
    'payment_instructions',
    'Payment',
    'How to pay',
    'Optional. In your own words, for example what is paid before you begin.',
  ],
  "a firm's own costs on a job, and what its quotation file is not": [
    'What is left pays for everything that is on no bill here, such as your office and your profit.',
    'This is a quotation, not a tax invoice.',
  ],
  'the warning against typing payment details into a record': [
    'Remove links, phone numbers and payment IDs. Agree how to pay directly with',
  ],
  'advice to measure before buying something from somebody else': [
    'Every size says where it comes from. Check the open items before you buy or build.',
    'Sizes are the ones you typed. Check them before you buy or build.',
    'Sizes are estimates. Measure the room before you buy or build.',
    'A picture to explore a look. Sizes and safety are not checked. Measure the room and make a plan before you buy or build.',
    'The maker has not confirmed this size to Tatva. Use it to get a feel for the room, and ask the maker before you measure or buy.',
    'The supplier gave this size. The maker has not confirmed it to Tatva, so ask before you measure or buy.',
    'The maker gave Tatva this size. Still measure your room before you buy.',
    'Demo size. Edit it to match the piece you buy.',
    'Tatva demo template, not a product. Edit the size to match what you buy.',
    'From a source that allowed us to use it, not confirmed for a purchase.',
    'This quote has no items to buy.',
  ],
  'staff pages only: credits are given by Tatva and cannot be bought, and what a run cost Tatva': [
    'Payments are not set up yet, so credits can only be given by Tatva.',
    'Payments are not set up yet.',
    '), estimates, not invoices.',
  ],
  'a credit given back after a failed Tatva AI run, never money': ['refund'],
  "the heading of the boards block on a professional's Home, a recorded choice (D-A1-15): it lists boards, and nothing can be bought":
    ['Your purchases and boards', 'purchases'],
  'a note on why a picture is not offered': [
    'Photo-style Tatva AI renders need a paid image model, which is a founder decision (OD-02, OD-08). Until then, the 3D view with your chosen floor and wall finishes is the honest picture of this plan, and you can download it from Export.',
  ],
  'the names of two sums that do not agree inside a quote, never shown': [
    'sum_over_payable',
    'sum_under_payable',
  ],
  'a building rule about floor area, paid to the authority': [
    '). Additional FAR on payment (Note I) is not counted.',
  ],
};
export const ALLOWED = new Set(Object.values(REASONS).flat());

/** `PayNowButton`, `pay-now` and `payNow` read as "Pay Now Button", "pay now" and "pay Now". */
const spaced = (name) => name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[^A-Za-z0-9]+/g, ' ');

/** The names a file draws or brings in: JSX tags and imported packages. */
function names(file, text) {
  const out = [];
  const visit = (n) => {
    if (ts.isJsxOpeningLikeElement(n)) out.push(n.tagName.getText());
    if (ts.isImportDeclaration(n)) out.push(n.moduleSpecifier.text);
    ts.forEachChild(n, visit);
  };
  visit(parse(file, text));
  return out;
}

export function routesOf(text) {
  return [...text.matchAll(/'((?:GET|POST|PUT|PATCH|DELETE) \/api\/v1\/\S*) \w+'/g)].map(
    (m) => m[1],
  );
}

/** What speaks of payment under `base` and is not allowed, and the allowed words that were met. */
export function scan(base = repository, trees = TREES) {
  const files = trees.flatMap((t) => sourcesIn(base, t)).filter((f) => !NOT_SHOWN.test(f.path));
  const found = [];
  const met = new Set();
  // Parsing is the slow part, and a file that never uses one of the words has nothing to find.
  for (const { path, text } of files) {
    if (PAYMENT.test(spaced(path))) found.push({ where: path, what: 'the name of the file' });
    if (!PAYMENT.test(text) && !PAYMENT.test(spaced(text))) continue;
    for (const said of words(path, text)) {
      if (!PAYMENT.test(said) && !PAYMENT.test(spaced(said))) continue;
      if (ALLOWED.has(said)) met.add(said);
      else found.push({ where: path, what: said });
    }
    for (const name of names(path, text))
      if (PAYMENT.test(spaced(name))) found.push({ where: path, what: `<${name}>` });
  }
  const routes = routesOf(readFileSync(new URL(ROUTES, base), 'utf8'));
  for (const route of routes)
    if (PAYMENT.test(spaced(route))) found.push({ where: 'the API', what: route });
  return { files: files.length, routes: routes.length, found, met };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { files, routes, found } = scan();
  for (const f of found) console.log(`${f.where}\t${f.what}`);
  console.log(`${found.length} payment controls in ${files} files and ${routes} API routes`);
  process.exit(found.length ? 1 : 0);
}
