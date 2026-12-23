import { expect, test } from '@playwright/test';
import type { ClaimReasonCode } from '@tatva/contracts';
import { CASE_ID, caseFixture } from '../src/lib/verification-case.fixture';
import { signInStaff } from './session';
import { apiError, routeCase, routeQueue } from './verification-routes';

/**
 * HZ-03 (SCR-80): staff verify one claim of a case in the console, with the value they saw, and a
 * rejection needs its reason. The routes are answered here; that only this decision verifies, that it
 * is audited, and that homeowners then see the badge run against the real API in
 * apps/api/test/professional-claims.e2e.test.ts and professional-claims-public.e2e.test.ts.
 * TEST FIXTURES only, never a real professional.
 */
const CASE = `http://admin.localhost:3000/verifications/${CASE_ID}`;
const COA = '00000000-0000-4000-8000-0000000d0001';
const GSTIN = '00000000-0000-4000-8000-0000000d0002';
const REASON: ClaimReasonCode = 'not_in_register';

test.skip(({ isMobile }) => isMobile, 'The console is used on a computer');

test('staff verify a COA claim and reject a GSTIN with a reason', async ({ context, page }) => {
  test.setTimeout(60_000);
  await signInStaff(context, 'ops');
  await routeQueue(page);
  const claim = (id: string, kind: 'coa' | 'gstin', value: string) => ({
    id,
    kind,
    value,
    state: 'submitted',
    evidence_file_id: null,
    decided_on: null as string | null,
    reason_code: null as string | null,
    note: null,
    evidence_document_id: null,
  });
  const claims = [claim(COA, 'coa', 'CA/2019/12345'), claim(GSTIN, 'gstin', '27AAPFU0939F1ZV')];
  const { calls } = await routeCase(page, caseFixture(), (call) => {
    const base = `/verifications/${CASE_ID}/claims`;
    if (call.method === 'GET' && call.path === base)
      return { status: 200, body: { claims, required: ['coa'] } };
    const c = claims.find((x) => call.path === `${base}/${x.id}/decision`);
    if (!c || call.method !== 'POST') return null;
    const body = call.body as { decision: string; reason_code: string | null; value_seen: string };
    if (body.value_seen !== c.value) return { status: 409, body: apiError('INVALID_STATE') };
    c.state = body.decision;
    c.reason_code = body.reason_code;
    c.decided_on = '2026-12-22';
    return {
      status: 200,
      body: {
        id: c.id,
        kind: c.kind,
        value: c.value,
        state: c.state,
        evidence_file_id: c.evidence_file_id,
        decided_on: c.decided_on,
        reason_code: c.reason_code,
      },
    };
  });
  await page.goto(CASE);
  await page
    .getByRole('dialog', { name: 'Why are you opening this case?' })
    .getByRole('button', { name: 'Open case' })
    .click();

  const list = page.getByRole('list', { name: 'Claims' });
  const coa = list.getByRole('listitem').filter({ hasText: 'CA/2019/12345' });
  await expect(coa.getByText('COA registration (required)')).toBeVisible();
  await expect(coa.getByText('Submitted, waiting')).toBeVisible();
  await coa.getByRole('button', { name: /COA registration/ }).click();
  await coa.getByRole('radio', { name: 'Verify' }).check();
  await coa.getByRole('button', { name: 'Record decision' }).click();
  await expect(coa.getByText('Verified by Tatva')).toBeVisible();

  const gst = list.getByRole('listitem').filter({ hasText: '27AAPFU0939F1ZV' });
  await gst.getByRole('button', { name: /GSTIN/ }).click();
  await gst.getByRole('radio', { name: 'Reject' }).check();
  // Without a reason it cannot be sent.
  await expect(gst.getByRole('button', { name: 'Record decision' })).toBeDisabled();
  await gst.getByRole('combobox', { name: 'Reason' }).selectOption(REASON);
  await gst.getByRole('button', { name: 'Record decision' }).click();
  await expect(gst.getByText('Rejected', { exact: true })).toBeVisible();

  const sent = calls.filter((c) => c.path.endsWith('/decision'));
  expect(sent.map((c) => c.body)).toEqual([
    { decision: 'verified', reason_code: null, note: null, value_seen: 'CA/2019/12345' },
    {
      decision: 'rejected',
      reason_code: REASON,
      note: null,
      value_seen: '27AAPFU0939F1ZV',
    },
  ]);
  for (const c of sent) expect(c.headers['x-action-reason']).toBeTruthy();
});
