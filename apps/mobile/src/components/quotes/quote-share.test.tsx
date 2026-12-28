import { fireEvent, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { flush, wrap } from '../project-record/testing';
import { QuoteShareActions } from './QuoteShareActions';

/** INT-05 walk step 4: what a press on "Share to WhatsApp" hands over, whole. TEST FIXTURES. */
const mockShare = jest.fn((_jobId: string, _version: number) =>
  Promise.resolve({ token: 'made-up-token' }),
);
jest.mock('@/lib/quotes', () => ({
  proQuoteApi: { share: (jobId: string, version: number) => mockShare(jobId, version) },
}));
jest.mock('@/lib/share', () => ({ publicUrl: (path: string) => `https://x.test${path}` }));
jest.mock('@/lib/connection', () => ({ useIsOffline: () => false }));

it('WhatsApp gets the quote number, the business, the date and the link, and nothing else', async () => {
  const opened = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  wrap(
    <QuoteShareActions
      jobId="job-1"
      version={2}
      quoteNumber="QT/2026-27/0004"
      business="Shah Interiors"
      validUntil="2026-12-31"
    />,
  );
  for (let i = 0; i < 2; i += 1) {
    fireEvent.press(screen.getByRole('button', { name: /WhatsApp/ }));
    await flush();
  }
  const [url] = opened.mock.calls[0]!;
  expect(url.startsWith('https://wa.me/?text=')).toBe(true);
  expect(decodeURIComponent(url.split('text=')[1]!)).toBe(
    'Quotation QT/2026-27/0004 from Shah Interiors, valid until 31 Dec 2026 https://x.test/shared/quote/made-up-token',
  );
  // Pressed again, the same link goes out: a second one is never made.
  expect(opened).toHaveBeenCalledTimes(2);
  expect(mockShare).toHaveBeenCalledTimes(1);
});
