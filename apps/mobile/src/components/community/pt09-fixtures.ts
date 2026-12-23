/** PT-09 test data (not a test file itself). Every name here is a TEST FIXTURE. */
export const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const PRO = {
  id: id(50),
  slug: 'oakline-test',
  display_name: 'Oakline Test',
  is_sample: false,
};
export const image = (n: number) => ({
  file_id: id(900 + n),
  url: `https://img.test/${n}.jpg`,
  alt: `Photo ${n}`,
  width: 1200,
  height: 900,
});
export const story = (n: number, over: Record<string, unknown> = {}) => ({
  project_id: id(n),
  title: `Home ${n}`,
  room_type: 'kitchen',
  city_slug: 'gurugram',
  area: { id: id(70), slug: 'sector-56', name: 'Sector 56' },
  published_at: `2026-12-${String(n).padStart(2, '0')}T00:00:00.000Z`,
  cover: image(n),
  photo_count: 3,
  professional: PRO,
  ...over,
});
export const mine = (n: number, over: Record<string, unknown> = {}) => ({
  id: id(n),
  status: 'waiting',
  question: `Which laminate is this ${n}?`,
  question_held: false,
  photo: { image_id: id(300), project_id: id(1), project_title: 'Home 1', image: image(1) },
  professional: PRO,
  answer: null,
  answer_held: false,
  answer_public: false,
  decline_reason: null,
  asked_at: '2026-12-20T05:00:00.000Z',
  expires_at: '2026-12-23T05:00:00.000Z',
  answered_at: null,
  offer_consultation: false,
  ...over,
});
export const forPro = (n: number, over: Record<string, unknown> = {}) => {
  const { professional: _p, offer_consultation: _o, ...rest } = mine(n);
  return { ...rest, asker_first_name: 'Asha', publish_wished: false, ...over };
};
export const page = <T>(data: T[], next_cursor: string | null = null) => ({ data, next_cursor });
