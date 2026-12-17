import { describe, expect, it, vi } from 'vitest';
import { Msg91SmsSender } from './msg91.sender';

const answer = (status: number, body: unknown) =>
  vi.fn(() =>
    Promise.resolve(new Response(JSON.stringify(body), { status })),
  ) as unknown as typeof fetch;
const sender = (fetchImpl: typeof fetch, stepUp?: string) =>
  new Msg91SmsSender('test-auth-key', 'sign-in-template', stepUp, fetchImpl);

describe('Msg91SmsSender', () => {
  it('sends the code in the body and never puts the number in the address', async () => {
    const f = answer(200, { type: 'success', message: 'ref-1' });
    await expect(sender(f).sendOtp('+919876543210', '482915', 'sign_in')).resolves.toEqual({
      providerRef: 'ref-1',
    });
    const [url, init] = vi.mocked(f).mock.calls[0]!;
    expect(url as string).not.toContain('9876543210');
    expect(JSON.parse(init!.body as string)).toEqual({
      template_id: 'sign-in-template',
      short_url: '0',
      recipients: [{ mobiles: '919876543210', otp: '482915' }],
    });
  });

  it('treats a 200 answer of type error as a failed send, without repeating its text', async () => {
    const f = answer(200, { type: 'error', message: 'refused 919876543210' });
    const sent = sender(f).sendOtp('+919876543210', '482915', 'sign_in');
    await expect(sent).rejects.toThrow('MSG91 refused the message');
    await expect(sent).rejects.not.toThrow(/9876543210/);
  });

  it('fails on an error status and when the step-up template is missing', async () => {
    await expect(
      sender(answer(418, {})).sendOtp('+919876543210', '482915', 'sign_in'),
    ).rejects.toThrow('MSG91 responded 418');
    const f = answer(200, { type: 'success' });
    await expect(sender(f).sendOtp('+919876543210', '482915', 'step_up')).rejects.toThrow(
      /step-up template/,
    );
    expect(f).not.toHaveBeenCalled();
  });
});
