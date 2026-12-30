// QX-5 (INT-05 AC-5, INT-06 AC-5): no payment control on any quote or job screen. This reads every
// word those screens can show (string literals and JSX text, not comments), on the phone and on the
// web. A line that speaks of money moving must be one of the sentences below, none of which is a
// control. A new one fails here until a person has read it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { sources as tree, words } from './source-words.mjs';

const root = new URL('../../', import.meta.url);
const WEB = 'apps/web/src/components/member/';
const source = (dir) =>
  readdirSync(new URL(dir, root))
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.|testing|fixtures/.test(f))
    .map((f) => dir + f);
const files = [
  ...source('apps/mobile/src/components/quotes/'),
  ...source('apps/mobile/src/components/project-record/'),
  ...source(WEB).filter((f) => /\/(Job|Quote|ProQuotes|PublicQuote|quote)/.test(f)),
  // The other screens of journeys J4 to J6 (QA-05 AC-7): look, directory, profile, messages,
  // consultation, shortlist, project hub and Home.
  ...source('apps/mobile/src/components/discovery/'),
  ...source('apps/mobile/src/components/messaging/'),
  ...source('apps/mobile/src/components/projects/'),
  ...source('apps/mobile/src/components/home/'),
  // The same journeys on the web: the directory, a public profile, consultation, the signed-out and
  // signed-in pages under /professionals, and the signed-in member area.
  ...[
    'apps/web/src/components/directory/',
    'apps/web/src/components/public/',
    'apps/web/src/components/consultation/',
    'apps/web/src/app/site/professionals/',
    'apps/web/src/app/site/(member)/',
    WEB,
  ].flatMap((d) => tree(d).map((f) => f.path)),
].filter((f, i, all) => all.indexOf(f) === i);

export const PAYMENT =
  /\b(pay|pays|paid|paying|payments?|payable|checkout|wallet|upi|razorpay|net ?banking|card number|buy)\b/i;

/** Sentences and record labels that name payment without offering one. */
const SAID = [
  // The ranking promise on the directory.
  'Professionals who match your trade and area come first. Then those with recent work. No one pays to appear higher.',
  'Our team checks professionals before they appear. Profiles marked Sample are examples. No one pays to appear higher.',
  'In the app, the order of results follows a published rule. No one can pay to appear higher.',
  // The professional's own words on how they are paid, printed on the quote.
  'How your client pays you, outside Tatva',
  'Payment terms',
  'Payment terms, written by',
  'No payment terms were written.',
  'Payment terms changed',
  'Fix the payment terms to send',
  // Headings of a firm's own words on its proposal, the hint beside them, and what is left of a job.
  'Payment',
  'How to pay',
  'Optional. In your own words, for example what is paid before you begin.',
  'What is left pays for everything that is on no bill here, such as your office and your profit.',
  // The warning against typing payment details into a record.
  'Remove links, phone numbers and payment IDs. Agree how to pay directly with',
];

test('the scan reads the eight quote screens and the eight job screens', () => {
  for (const screen of [
    'QuoteBuilderScreen',
    'QuoteCompareScreen',
    'QuoteDocumentView',
    'ProQuotesScreen',
    'QuoteSetupScreens',
    'QuoteShareActions',
    'EstimateScreen',
    'AcceptScreen',
    'JobStartedScreen',
    'ProjectHomeScreen',
    'MilestonesScreen',
    'MilestoneDetailScreen',
    'MilestoneUpdateScreen',
    'IssuesScreen',
    'HandoverScreen',
    'ActivityScreen',
  ])
    assert.ok(
      files.some((f) => f.endsWith(`/${screen}.tsx`)),
      screen,
    );
  assert.ok(files.filter((f) => f.startsWith(WEB)).length >= 30);
  for (const dir of ['components/directory/', 'components/public/', 'site/professionals/'])
    assert.ok(
      files.some((f) => f.includes(dir)),
      dir,
    );
  // QA-05 AC-7 asks for the list: `QA_LIST=1 node --test <this file>` prints it.
  if (process.env.QA_LIST) for (const f of files) console.log(`SCREEN ${f}`);
});

test('a button that takes money would be caught', () => {
  const found = words('x.tsx', 'export const B = () => <Button title="Pay now">Pay</Button>;');
  assert.equal(found.filter((w) => PAYMENT.test(w) && !SAID.includes(w)).length, 2);
});

test('0 payment controls on the J4 to J6 screens, phone and web', () => {
  const hits = files.flatMap((f) =>
    words(f, readFileSync(new URL(f, root), 'utf8'))
      .filter((w) => PAYMENT.test(w) && !SAID.includes(w))
      .map((w) => `${f.split('/').pop()}: ${w}`),
  );
  assert.deepEqual(hits, []);
});
