import { dropRepeatPushes, SAME_TAP_MS } from './one-push';

const setup = () => {
  const push = jest.fn<void, [unknown]>();
  const r = { push };
  let at = 1000;
  dropRepeatPushes(r, () => at);
  const go = (href: string | object, ms = 0) => {
    at += ms;
    r.push(href);
  };
  return { push, go };
};

it('three quick taps on one row open one page, however slowly they are handled', () => {
  const { push, go } = setup();
  go('/boards/1/canvas');
  go('/boards/1/canvas', SAME_TAP_MS - 1);
  go('/boards/1/canvas', SAME_TAP_MS - 1);
  expect(push).toHaveBeenCalledTimes(1);
});

it('opens the same page again after a moment, and another page or its other settings at once', () => {
  const { push, go } = setup();
  go('/boards/1');
  go('/boards/1', SAME_TAP_MS);
  go('/boards/2');
  go({ pathname: '/plans/[id]', params: { id: '1', at: '1' } });
  go({ pathname: '/plans/[id]', params: { id: '1', at: '2' } });
  expect(push).toHaveBeenCalledTimes(5);
});
