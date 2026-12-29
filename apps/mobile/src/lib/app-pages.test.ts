import { Script } from 'node:vm';
import { PAGE_HELP, readHanded, whereTo } from './app-pages';

const O = 'https://site.test';
const ID = '00000000-0000-4000-8000-0000000e1001';

describe('where a link on a web page inside the app goes', () => {
  it.each([
    [`${O}/firm/${ID}`, { to: 'here' }],
    [`${O}/api/v1/auth/app-page?page=%2Ffirm`, { to: 'here' }],
    [`${O}/api/v1/files/${ID}/content?variant=display`, { to: 'here' }],
    [`${O}/studio/room?room=${ID}`, { to: 'app', href: `/room?id=${ID}` }],
    [`${O}/studio/plan?plan=${ID}`, { to: 'app', href: `/plans/${ID}` }],
    [`${O}/messages/${ID}`, { to: 'app', href: `/messages/${ID}` }],
    [`${O}/projects/${ID}`, { to: 'app', href: `/home-projects/${ID}` }],
    [`${O}/sign-in?next=%2Ffirm`, { to: 'signed-out' }],
    ['https://wa.me/?text=hello', { to: 'out', url: 'https://wa.me/?text=hello' }],
    [`${O}/privacy`, { to: 'out', url: `${O}/privacy` }],
    ['http://other.test/', { to: 'nowhere' }],
    ['intent://other.test#Intent;end', { to: 'nowhere' }],
    ['https://site.test.other.test/firm', { to: 'out', url: 'https://site.test.other.test/firm' }],
    ['https://site.test@other.test/firm', { to: 'out', url: 'https://site.test@other.test/firm' }],
  ])('%s', (url, goes) => expect(whereTo(url, O)).toEqual(goes));
});

describe('what a page hands to the phone', () => {
  it('takes a copied line and a named file, and nothing else', () => {
    expect(readHanded('{"tatva":1,"type":"copy","text":"a"}')).toEqual({ type: 'copy', text: 'a' });
    expect(
      readHanded('{"tatva":1,"type":"file","name":"../../rates 1.csv","data":"YQ=="}'),
    ).toEqual({ type: 'file', name: '-..-rates 1.csv', data: 'YQ==' });
    for (const raw of ['x', '{}', '{"type":"copy","text":"a"}', '{"tatva":1,"type":"open"}'])
      expect(readHanded(raw)).toBeNull();
  });
  it('is one script that parses', () => {
    expect(() => new Script(PAGE_HELP)).not.toThrow();
  });
});
