import { projectChoices } from './project-choices';

const p = (id: string, name: string, asset_count = 0) => ({ id, name, asset_count });

it("puts the design's own home first and keeps the rest in order", () => {
  const list = projectChoices([p('a', 'Flat'), p('b', 'Villa'), p('c', 'Farm')], 'c');
  expect(list.map((x) => x.id)).toEqual(['c', 'a', 'b']);
  expect(projectChoices([p('a', 'Flat'), p('b', 'Villa')]).map((x) => x.id)).toEqual(['a', 'b']);
});

it('tells homes with one name apart by what they hold, and saves under the plain name', () => {
  const list = projectChoices([p('a', 'Flat', 3), p('b', 'Flat', 1), p('c', 'Farm', 2)]);
  expect(list.map((x) => x.label)).toEqual(['Flat, 3 items', 'Flat, 1 item', 'Farm']);
  expect(list[0]!.name).toBe('Flat');
});
