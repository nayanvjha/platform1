// QA-08 FR-8 (MK-8, QX-5): 0 payment controls anywhere in the phone app, the website and the API. The
// scan is proven on a small copy of the folders with one offender added at a time, then run for real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ALLOWED, ROUTES, TREES, scan } from './payment-scan.mjs';

/** The clean copy: words and routes that come close to the ones looked for, and are not. */
const CLEAN = {
  'apps/mobile/src/components/Look.tsx':
    "// Pay now would be a control; a comment is not.\nimport { payload } from './payload';\n" +
    'export const A = () => <Button title="Repay the visit" onPress={() => send(payload)}>Save</Button>;',
  'apps/web/src/page.tsx': "export const T = 'No one pays to appear higher.';",
  // Tests and the notes on each switch are not screens.
  'apps/web/src/page.test.tsx': "expect(screen).not.toContain('Pay now');",
  'packages/contracts/src/feature-flags.ts': "export const NOTE = 'No checkout yet';",
  [ROUTES]: "['GET /api/v1/me/credits session', 'PATCH /api/v1/images/order session']",
};

/** Scans a copy of the clean folders with `offender` written over it. */
function withOffender(offender = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'payment-scan-'));
  try {
    for (const tree of TREES) mkdirSync(join(dir, tree), { recursive: true });
    for (const [path, text] of Object.entries({ ...CLEAN, ...offender })) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    return scan(pathToFileURL(`${dir}/`)).found;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('the clean copy has none', () => {
  assert.deepEqual(withOffender(), []);
});

for (const [name, path, text] of [
  ['a button on the phone', 'apps/mobile/src/New.tsx', '<Button title="Pay now" />'],
  ['words on the website', 'apps/web/src/new.tsx', '<a href="/x">Go to checkout</a>'],
  ['a link to a payment page', 'apps/web/src/new.tsx', '<a href="/orders/pay-now">Go</a>'],
  ['a Hindi word', 'apps/mobile/src/hindi.ts', "export const H = { pay: 'अभी भुगतान करें' };"],
  ['shared words', 'packages/contracts/src/words.ts', "export const W = 'Add to your wallet';"],
  ['a control with its words elsewhere', 'apps/mobile/src/New.tsx', '<PayNowButton label={w} />'],
  ['a provider kit', 'apps/mobile/src/New.tsx', "import Kit from 'react-native-razorpay';"],
  ['a page named for it', 'apps/web/src/app/invoice-payment/page.tsx', 'export default null;'],
  ['a template', 'apps/web/src/new.tsx', 'export const t = (n) => `Invoice ${n} is due`;'],
]) {
  test(`${name} is found`, () => {
    const found = withOffender({ [path]: text });
    assert.ok(found.length > 0);
    assert.ok(found.every((f) => f.where === path));
  });
}

test('a payment route of the API is found', () => {
  const found = withOffender({ [ROUTES]: "['POST /api/v1/quotes/:id/payments session']" });
  assert.deepEqual(found, [{ where: 'the API', what: 'POST /api/v1/quotes/:id/payments' }]);
});

test('0 payment controls on the phone, the website and the API', () => {
  const { files, routes, found, met } = scan();
  assert.deepEqual(found, []);
  // It read the product, not an empty folder or a list it no longer understands.
  assert.ok(files > 2000, `${files} files`);
  assert.ok(routes > 900, `${routes} routes`);
  // An allowed sentence that nothing says any more is taken out, so the list stays short.
  assert.deepEqual(
    [...ALLOWED].filter((w) => !met.has(w)),
    [],
  );
});
