import { forgetSteadyPhotos, steadyPhotos } from './steady-photos';

const at = (file: string, sig: string, extra = '', type = 'image%2Fjpeg', ttl = 300) =>
  `https://files.example/files/${file}/display.jpg?X-Amz-Algorithm=AWS4&X-Amz-Credential=c${sig}&X-Amz-Date=${sig}&X-Amz-Expires=${ttl}&X-Amz-Signature=${sig}&X-Amz-SignedHeaders=host${extra}&response-content-type=${type}&x-id=GetObject`;

beforeEach(forgetSteadyPhotos);

it('a page asked for again keeps the address of a picture it already shows', () => {
  const first = { data: [{ name: 'Balcony', cover: { url: at('a', '1') } }], next: null };
  expect(steadyPhotos(first, 0)).toEqual(first);
  const again = { data: [{ name: 'Balcony 2', cover: { url: at('a', '2') } }], next: null };
  const got = steadyPhotos(again, 60_000);
  expect(got.data[0]).toEqual({ name: 'Balcony 2', cover: { url: at('a', '1') } });
  expect(again.data[0]!.cover.url).toBe(at('a', '2'));
});

it('takes the new address once the old one is past its time, and never one from later', () => {
  steadyPhotos(at('a', '1'), 1_000);
  expect(steadyPhotos(at('a', '2'), 121_000)).toBe(at('a', '2'));
  expect(steadyPhotos(at('a', '3'), 5_000)).toBe(at('a', '3'));
});

it('another picture, a download, another kind of file or another life keep their own address', () => {
  steadyPhotos([at('a', '1'), at('a', '1', '', 'application%2Fpdf')], 0);
  const download = at('a', '2', '&response-content-disposition=attachment');
  const pdf = at('a', '2', '', 'application%2Fpdf');
  const long = at('a', '2', '', 'image%2Fjpeg', 604800);
  for (const url of [at('b', '2'), download, pdf, long]) expect(steadyPhotos(url, 1)).toBe(url);
});

it('leaves everything else as it came', () => {
  const v = { a: null, b: 1, c: true, d: undefined, e: 'http is a word', f: [] };
  expect(steadyPhotos(v, 0)).toEqual(v);
  expect(steadyPhotos(undefined, 0)).toBeUndefined();
});
