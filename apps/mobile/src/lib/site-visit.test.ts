import { wallWords } from '@tatva/design';
import {
  differenceOf,
  differenceWords,
  olderDifferences,
  olderReading,
  parseDraft,
  progressWords,
  readLength,
  roomFor,
  sendBlocker,
  toMeasurements,
  visitWithCorrections,
} from './site-visit';
import { homePlan } from './plan-test-fixtures';

jest.mock('expo-file-system', () => ({ File: class {}, Paths: { document: '' } }));
jest.mock('./api', () => ({ api: { request: jest.fn() } }));

describe('BF-141 site visit on the phone (DS-055 item 3)', () => {
  it('reads millimetres and feet and inches', () => {
    expect(readLength('4,010', false)).toBe(4010);
    expect(readLength('10\' 6"', true)).toBe(3200);
    expect(readLength('10 ft 6 in', true)).toBe(3200);
    expect(readLength('abc', false)).toBeNull();
    expect(readLength('', true)).toBeNull();
  });

  it('shows the difference and whether it is outside the tolerance', () => {
    expect(differenceOf(4000, 4015, 20)).toEqual({ diff: 15, outside: false });
    expect(differenceOf(4000, 3950, 20)).toEqual({ diff: -50, outside: true });
  });

  it('says honest progress and blocks sending until every photo is sent', () => {
    const draft = {
      w1: { element_id: 'w1', measured_mm: 4000, note: '', photo_file_ids: ['f1'], pending: [] },
      w2: { element_id: 'w2', measured_mm: null, note: '', photo_file_ids: [], pending: [] },
    };
    expect(progressWords(draft, 14)).toBe('1 of 14 walls measured');
    expect(sendBlocker(draft, 1)).toBeNull();
    expect(sendBlocker({ w1: { ...draft.w1, pending: ['uri'] } }, 1)).toMatch(/waiting to upload/);
    expect(sendBlocker({ w1: { ...draft.w1, photo_file_ids: [] } }, 1)).toMatch(/at least 1 photo/);
    expect(sendBlocker({}, 1)).toMatch(/at least one wall/);
    expect(toMeasurements(draft)).toEqual([
      { element_id: 'w1', measured_mm: 4000, photo_file_ids: ['f1'] },
    ]);
  });
});

describe('PS-03 inside-face readings on the phone (FR-1, FR-3, FR-8, FR-9)', () => {
  const draft = {
    w1: {
      element_id: 'w1',
      measured_mm: 3770,
      note: '',
      photo_file_ids: ['f1'],
      pending: [],
      room_id: 'r1',
    },
    w2: { element_id: 'w2', measured_mm: 4000, note: '', photo_file_ids: ['f2'], pending: [] },
  };

  it('sends no basis or room to a server that does not say it reads them (AC-5)', () => {
    expect(toMeasurements(draft)).toEqual([
      { element_id: 'w1', measured_mm: 3770, photo_file_ids: ['f1'] },
      { element_id: 'w2', measured_mm: 4000, photo_file_ids: ['f2'] },
    ]);
    expect(toMeasurements(draft, false)).toEqual(toMeasurements(draft));
  });

  it('sends the basis and room when supported; a wall with no room is centre to centre', () => {
    expect(toMeasurements(draft, true)).toEqual([
      {
        element_id: 'w1',
        measured_mm: 3770,
        photo_file_ids: ['f1'],
        basis: 'inside_face',
        room_id: 'r1',
      },
      { element_id: 'w2', measured_mm: 4000, photo_file_ids: ['f2'], basis: 'centre_line_legacy' },
    ]);
  });

  it('still reads a draft an older build kept (no room)', () => {
    const old = JSON.stringify({
      w2: { element_id: 'w2', measured_mm: 4000, note: '', photo_file_ids: [], pending: [] },
    });
    expect(parseDraft(old).w2!.measured_mm).toBe(4000);
    expect(parseDraft('not json')).toEqual({});
  });

  it('picks the room chip and the drawn length to compare with', () => {
    const wall = {
      wall_id: 'w1',
      level_id: 'l1',
      level_name: 'Ground',
      rooms: ['Bedroom', 'Hall'],
      drawn_mm: 4000,
      room_options: [
        { room_id: 'r1', name: 'Bedroom', inside_mm: 3770 },
        { room_id: 'r2', name: 'Hall', inside_mm: 3780 },
      ],
      open_wall: false,
    };
    expect(roomFor(wall, null)).toEqual(wall.room_options[0]);
    expect(roomFor(wall, 'r2')).toEqual(wall.room_options[1]);
    expect(roomFor({ ...wall, room_options: [], open_wall: true }, 'r1')).toBeNull();
    expect(roomFor({ ...wall, room_options: undefined, open_wall: undefined }, null)).toBeNull();
  });

  it('says the difference in words with its basis, never by colour alone', () => {
    expect(differenceWords(3770, 3774, 10, true)).toBe(
      '4 mm longer than the plan, inside to inside',
    );
    expect(differenceWords(3770, 3730, 10, true)).toBe(
      '40 mm shorter than the plan, inside to inside, outside the tolerance',
    );
    expect(differenceWords(4000, 4000, 10, false)).toBe('Matches the plan, centre to centre');
  });
});

describe('PS-03 the owner is offered the newest visit with corrections', () => {
  const visit = (id: string, status: string, at: string | null, outside: boolean) =>
    ({
      id,
      status,
      submitted_at: at,
      differences: [{ within_tolerance: !outside }],
    }) as unknown as Parameters<typeof visitWithCorrections>[0][number];

  it('picks the newest submitted visit with a wall outside the tolerance', () => {
    expect(
      visitWithCorrections([
        visit('a', 'submitted', '2026-12-01T00:00:00.000Z', true),
        visit('b', 'submitted', '2026-12-10T00:00:00.000Z', true),
        visit('c', 'submitted', '2026-12-12T00:00:00.000Z', false),
        visit('d', 'in_progress', null, true),
      ])?.id,
    ).toBe('b');
    expect(
      visitWithCorrections([visit('c', 'submitted', '2026-12-12T00:00:00.000Z', false)]),
    ).toBeNull();
  });
});

describe('PS-03 FR-2: readings an older app took centre to centre', () => {
  const wall = {
    wall_id: 'w1',
    level_id: 'l1',
    level_name: 'Ground floor',
    rooms: ['Bedroom'],
    drawn_mm: 4000,
    room_options: [{ room_id: 'r1', name: 'Bedroom', inside_mm: 3770 }],
    open_wall: false,
  };
  const entry = { element_id: 'w1', measured_mm: 3960, note: '', photo_file_ids: [], pending: [] };

  it('are told from an inside reading, an open wall and a wall not measured', () => {
    expect(olderReading(wall, entry)).toBe(true);
    expect(olderReading(wall, { ...entry, room_id: 'r1' })).toBe(false);
    expect(olderReading(wall, { ...entry, measured_mm: null })).toBe(false);
    expect(olderReading({ ...wall, room_options: [], open_wall: true }, entry)).toBe(false);
  });

  it('say so in the difference line', () => {
    expect(differenceWords(4000, 3960, 20, false, true)).toBe(
      '40 mm shorter than the plan, centre to centre (older app), outside the tolerance',
    );
  });

  it('are listed for the owner only when outside the tolerance, with the rooms of the wall', () => {
    const d = (wall_id: string, basis: string, within_tolerance: boolean) => ({
      wall_id,
      basis,
      within_tolerance,
    });
    const visit = {
      differences: [
        d('a', 'centre_line_legacy', false),
        d('b', 'centre_line_legacy', true),
        d('c', 'inside_face', false),
      ],
    } as never;
    expect(olderDifferences(visit).map((x) => x.wall_id)).toEqual(['a']);
    const plan = homePlan('user');
    const words = plan.walls.map((w) => wallWords(plan, w.id));
    expect(words).toContain('The wall of Bedroom 1 and Kitchen');
    expect(wallWords(plan, 'gone')).toBe('A wall');
  });
});

it('keeps what is being typed and the size of a waiting photo in the saved draft', () => {
  const draft = {
    w1: {
      element_id: 'w1',
      measured_mm: null,
      note: '',
      photo_file_ids: [],
      pending: ['file://a'],
      typing: { text: "10' 6", feet: true },
      sizes: { 'file://a': { width: 4000, height: 3000 } },
    },
  };
  expect(parseDraft(JSON.stringify(draft))).toEqual(draft);
});

it('counts a photo on the phone only while the send waits for a connection', () => {
  const draft = {
    w1: { element_id: 'w1', measured_mm: 3000, note: '', photo_file_ids: [], pending: ['a'] },
  };
  expect(sendBlocker(draft, 1)).toMatch(/waiting to upload/);
  expect(sendBlocker(draft, 1, true)).toBeNull();
});
