import {
  AI_SELECTION_LIMIT,
  AiSelectionList,
  AiSelectionTarget,
  AiSelectionWrite,
  Approval,
  BrainPanel,
  ErrorEnvelope,
  HomeProjectDetail,
  ProjectAssetList,
  ProjectBrain,
  ProjectJourney,
  SpineProjectList,
} from '@tatva/contracts';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FIXTURE_STYLE, PRIVATE_WORDS, settingsFor } from './concept-fixture';
import { createHarness, type Harness } from './harness';
import { bearer, memberFactory } from './member';

/**
 * INT-02 (`mvx_ai_project_records`): Tatva AI pictures and products chosen for a home project. One
 * chosen per room, the one before kept as a concept, removal with undo, the Brain's line, and who may
 * read and write. TEST FIXTURES only; no model is called.
 */
let h: Harness;
const PREFIX = '97540';
type Who = { token: string; userId: string };
let owner: Who;
let editor: Who;
let viewer: Who;
let outsider: Who;
let pro: Who;
let projectId: string;
const server = () => h.app.getHttpServer();
const setFlag = (key: string, enabled: boolean) => h.db.sql`
  INSERT INTO settings (key, value, description) VALUES (${key}, ${JSON.stringify({ enabled })}::jsonb, 'test')
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
const api = (m: 'get' | 'post' | 'patch' | 'delete', path: string, who: Who, body?: object) => {
  const r = request(server())[m](`/api/v1${path}`).set(bearer(who.token));
  return body ? r.send(body) : r;
};
const base = () => `/home-projects/${projectId}/ai-selections`;
const codeOf = (body: unknown) => ErrorEnvelope.parse(body).error.code;
const list = async (who: Who = owner) =>
  AiSelectionList.parse((await api('get', base(), who).expect(200)).body);
const choose = async (body: object, status = 201, who: Who = owner) => {
  const r = await api('post', base(), who, body);
  expect(r.status).toBe(status);
  return AiSelectionWrite.parse(r.body);
};

/** A picture file of `who`, scanned clean. */
async function pictureFile(who: Who, moderation = 'approved'): Promise<string> {
  const id = randomUUID();
  await h.db.sql`
      INSERT INTO files (id, owner_user_id, purpose, storage_key, mime, size_bytes, width, height, scan_status,
                         moderation_status, exif_stripped, upload_completed_at, source_kind, variants)
      VALUES (${id}, ${who.userId}, 'ai_output', ${`files/${id}/d.jpg`}, 'image/jpeg', 10, 100, 75, 'clean',
              ${moderation}, true, now(), 'ai_output',
              ${JSON.stringify({ display: `files/${id}/d.jpg`, thumb: `files/${id}/d.jpg` })}::jsonb)`;
  return id;
}

/** A room design of `who` with one Tatva AI picture; the picture's moderation state is the caller's. */
async function design(
  who: Who,
  opts: { room?: string; moderation?: string; homeProject?: string | null; ai?: boolean } = {},
): Promise<string> {
  const [d] = await h.db.sql<{ id: string }[]>`
    INSERT INTO design_projects (owner_user_id, title, room_type, kind, home_project_id)
    VALUES (${who.userId}, 'Modern warm', ${opts.room ?? 'living'}, 'workspace', ${opts.homeProject ?? null})
    RETURNING id`;
  const f = await pictureFile(who, opts.moderation);
  const [v] = await h.db.sql<{ id: string }[]>`
    INSERT INTO redesign_versions (project_id, user_id, number, kind, file_id, original_file_id, made_with_ai)
    VALUES (${d!.id}, ${who.userId}, 3, ${opts.ai === false ? 'original' : 'ai_redesign'}, ${f}, ${f},
            ${opts.ai !== false}) RETURNING id`;
  return v!.id;
}

async function join(who: Who, seq: string, role: string) {
  await api('post', `/home-projects/${projectId}/members`, owner, {
    phone: `${PREFIX}${seq}`,
    role,
  }).expect(201);
  const mine = SpineProjectList.parse((await api('get', '/me/projects', who).expect(200)).body);
  const row = mine.data.find((p) => p.id === projectId)!;
  await api('post', `/me/project-invites/${row.invite_id}/accept`, who).expect(200);
}

beforeAll(async () => {
  h = await createHarness({ valkeyDb: 11 });
  const make = memberFactory(h, PREFIX);
  owner = await make('Asha Rao', 'homeowner'); // 00000
  editor = await make('Ravi Rao', 'homeowner'); // 00001
  viewer = await make('Kabir Das', 'homeowner'); // 00002
  outsider = await make('Stranger Person', 'homeowner'); // 00003
  pro = await make('Meera Pro', 'homeowner'); // 00004
  await h.valkey.flushdb();
  for (const f of ['plan_studio', 'project_spine', 'mvx_ai_project_records'])
    await setFlag(`features.${f}`, true);
  projectId = HomeProjectDetail.parse(
    (await api('post', '/home-projects', owner, { name: 'My home' }).expect(201)).body,
  ).id;
  await join(editor, '00001', 'editor');
  await join(viewer, '00002', 'viewer');
  await join(pro, '00004', 'professional');
});
afterAll(async () => {
  await h?.close();
});
beforeEach(async () => {
  await h.valkey.flushdb();
  await h.db.sql`DELETE FROM project_ai_selections`;
});

describe('choosing', () => {
  it('is 404 on every route while the switch is off, and the project reads the same', async () => {
    const version = await design(owner);
    const made = await choose({ redesign_version_id: version });
    await setFlag('features.mvx_ai_project_records', false);
    const id = made.selection_id;
    for (const res of [
      await api('get', base(), owner),
      await api('post', base(), owner, { redesign_version_id: version }),
      await api('patch', `${base()}/${id}`, owner, { note: 'x' }),
      await api('delete', `${base()}/${id}`, owner),
      await api('post', `${base()}/${id}/undo`, owner),
    ]) {
      expect(res.status).toBe(404);
      expect(codeOf(res.body)).toBe('FEATURE_OFF');
    }
    const brain = ProjectBrain.parse(
      (await api('get', `/home-projects/${projectId}/brain`, owner).expect(200)).body,
    );
    expect(brain.finishes).toEqual([]);
    await setFlag('features.mvx_ai_project_records', true);
  });

  it('files the picture under the project with its label, room and version in one call', async () => {
    const version = await design(owner);
    const w = await choose({ redesign_version_id: version, note: ' Warm wood ' });
    expect(w.list.selections).toHaveLength(1);
    expect(w.list.selections[0]).toMatchObject({
      id: w.selection_id,
      role: 'selected',
      room_key: 't:living',
      room_name: 'Living room',
      label_key: 'ai_concept',
      version_number: 1,
      redesign_version_id: version,
      note: 'Warm wood',
      available: true,
    });
    const assets = ProjectAssetList.parse(
      (await api('get', `/home-projects/${projectId}/assets`, owner).expect(200)).body,
    );
    expect(assets.data.some((a) => a.ref_id === version && a.made_with_ai)).toBe(true);
    // The same press again (an answer that was lost) makes nothing new.
    const again = await choose({ redesign_version_id: version }, 200);
    expect(again.selection_id).toBe(w.selection_id);
    expect(again.list.selections).toHaveLength(1);
    expect(again.list.selections[0]!.note).toBe('Warm wood');
  });

  it('holds a board, a moodboard and a concept side by side in one project (AC-4, CM-7)', async () => {
    const version = await design(owner);
    await choose({ redesign_version_id: version });
    const [board] = await h.db.sql<{ id: string }[]>`
      INSERT INTO boards (owner_user_id, name) VALUES (${owner.userId}, 'Saved ideas') RETURNING id`;
    const add = `/home-projects/${projectId}/assets`;
    const keyed = (path: string, body: object) =>
      api('post', path, owner).set('Idempotency-Key', randomUUID()).send(body).expect(201);
    await keyed(add, { kind: 'board', board_id: board!.id });
    // A moodboard joins its project when it is made there.
    await setFlag('features.canvas_web', true);
    const mood = (
      await keyed('/canvas/documents', { title: 'Warm moodboard', home_project_id: projectId })
    ).body as { id: string };
    // The owner, and a family member who can only look, see all three.
    for (const who of [owner, viewer]) {
      const seen = ProjectAssetList.parse((await api('get', add, who).expect(200)).body).data;
      const kinds = [version, board!.id, mood.id].map((id) => seen.find((a) => a.ref_id === id));
      expect(kinds.map((a) => a?.kind)).toEqual(['redesign_version', 'board', 'canvas_document']);
    }
  });

  it("says where one press goes: the design's own project, the only one, or asks", async () => {
    const target = (v: string, who: Who = owner) =>
      api('get', `/me/ai-selections/target?redesign_version_id=${v}`, who);
    const version = await design(editor);
    const before = AiSelectionTarget.parse((await target(version, editor).expect(200)).body);
    expect(before).toMatchObject({ project: { id: projectId, name: 'My home' }, selection: null });
    expect(before.rooms.length).toBeGreaterThan(0);
    const w = await choose({ redesign_version_id: version }, 201, editor);
    const after = AiSelectionTarget.parse((await target(version, editor).expect(200)).body);
    expect(after.selection?.id).toBe(w.selection_id);
    // A second project they can change: nothing is guessed for a picture in neither.
    const second = HomeProjectDetail.parse(
      (await api('post', '/home-projects', editor, { name: 'Flat two' }).expect(201)).body,
    ).id;
    const open = AiSelectionTarget.parse((await target(await design(editor), editor)).body);
    expect([open.project, open.projects.length]).toEqual([null, 2]);
    const filed = await design(editor, { homeProject: second });
    expect(AiSelectionTarget.parse((await target(filed, editor)).body).project?.id).toBe(second);
    // A viewer's own picture has nowhere to go, and nobody can ask about another person's.
    const none = AiSelectionTarget.parse((await target(await design(viewer), viewer)).body);
    expect([none.project, none.projects]).toEqual([null, []]);
    await target(version, owner).expect(404);
  });

  it('AI-12 FR-3: says how the picture was made, to the household and to an app that reads it', async () => {
    const version = await design(owner);
    await settingsFor(h.db.sql, version, owner.userId);
    // An edit made from it: its own change, with the style and settings it came from.
    const [edited] = await h.db.sql<{ id: string }[]>`
      INSERT INTO redesign_versions (project_id, user_id, number, kind, file_id, original_file_id,
                                     made_with_ai, source_version_id)
      SELECT project_id, user_id, 4, 'ai_redesign', ${await pictureFile(owner)}, original_file_id, true, id
        FROM redesign_versions WHERE id = ${version} RETURNING id`;
    await h.db.sql`
      INSERT INTO workspace_edits (project_id, user_id, base_version_id, kind, scope, instruction,
                                   status, result_version_id)
      SELECT project_id, user_id, ${version}, 'colour', 'local', ${PRIVATE_WORDS}, 'done', ${edited!.id}
        FROM redesign_versions WHERE id = ${version}`;
    await choose({ redesign_version_id: version, role: 'concept' });
    await choose({ redesign_version_id: edited!.id, role: 'concept', room_key: 't:dining' });
    const read = (who: Who, feature = 'selection_facts') =>
      api('get', base(), who).set('x-tatva-client-features', feature).expect(200);

    // Nothing new for an installed app, nor while saving and sharing is off.
    expect((await list()).selections.every((s) => s.facts === undefined)).toBe(true);
    const off = AiSelectionList.parse((await read(owner)).body);
    expect(off.selections.every((s) => s.facts === undefined)).toBe(true);
    // The switch, with the ones it needs.
    const flags = ['ai', 'room_upload', 'ai_workspace', 'mvx_ai_save_share'];
    for (const f of flags) await setFlag(`features.${f}`, true);
    try {
      const body: unknown = (await read(viewer)).body;
      expect(JSON.stringify(body)).not.toContain(PRIVATE_WORDS);
      const got = AiSelectionList.parse(body).selections;
      const of = (id: string) => got.find((s) => s.redesign_version_id === id)!.facts!;
      expect(of(version)).toMatchObject({
        style: FIXTURE_STYLE.display_name,
        settings: [
          'What stays: Strict',
          'Colour mood: Warm neutrals',
          'Time of day: Evening',
          'Walls: Paint',
        ],
      });
      expect(of(version).source_file_id).toEqual(expect.any(String));
      expect(of(version).changed).toContain('Walls in paint, your choice');
      expect(of(edited!.id)).toMatchObject({
        style: FIXTURE_STYLE.display_name,
        settings: of(version).settings,
        changed: ['New colour on one part'],
      });
      // The room photo it was made from, for the household and nobody else.
      const asset = got.find((s) => s.redesign_version_id === version)!.asset_id;
      const photo = `/home-projects/${projectId}/assets/${asset}/link?variant=thumb&of=source`;
      await api('get', photo, viewer).expect(200);
      await api('get', photo, pro).expect(404);
      await api('get', photo, outsider).expect(404);
    } finally {
      for (const f of flags) await setFlag(`features.${f}`, false);
    }
  });

  it('INT-02 FR-4: tells the maker, and an app that reads it, which design a picture came from', async () => {
    const version = await design(owner);
    await choose({ redesign_version_id: version });
    const [v] = await h.db.sql<{ project_id: string }[]>`
      SELECT project_id FROM redesign_versions WHERE id = ${version}`;
    const read = async (who: Who, feature: string) =>
      AiSelectionList.parse(
        (await api('get', base(), who).set('x-tatva-client-features', feature).expect(200)).body,
      ).selections[0]!.source;
    expect(await read(owner, 'selection_facts,selection_source')).toEqual({
      kind: 'design',
      id: v!.project_id,
    });
    // An installed app, and a member who cannot open the design, are told nothing.
    expect(await read(owner, 'selection_facts')).toBeUndefined();
    expect(await read(viewer, 'selection_source')).toBeUndefined();
    expect(await read(editor, 'selection_source')).toBeUndefined();
  });

  it('INT-02 FR-2: lists a product picked from Shop the look under its room', async () => {
    const [m] = await h.db.sql<{ id: string }[]>`
      INSERT INTO catalogue_makers (slug, name) VALUES ('look-maker', 'TEST Maker') RETURNING id`;
    const [p] = await h.db.sql<{ id: string }[]>`
      INSERT INTO catalogue_products (maker_id, slug, name, category)
      VALUES (${m!.id}, 'look-cane-chair', 'TEST Cane chair', 'chair') RETURNING id`;
    const body = { catalogue_product_id: p!.id, role: 'product', room_key: 't:living' };
    await choose(body);
    // The same pick again is the same record.
    await choose(body, 200);
    const got = (await list()).selections;
    expect(got.map((s) => [s.role, s.room_name, s.label_key, s.version_number])).toEqual([
      ['product', 'Living room', null, null],
    ]);
    // It never takes the chosen picture's place.
    await choose({ redesign_version_id: await design(owner) });
    expect((await list()).selections.map((s) => s.role).sort()).toEqual(['product', 'selected']);
  });

  it('asks before replacing, then keeps the old one as a concept', async () => {
    const a = await choose({ redesign_version_id: await design(owner) });
    const second = await design(owner);
    const no = await api('post', base(), owner, { redesign_version_id: second });
    expect(no.status).toBe(409);
    expect(codeOf(no.body)).toBe('AI_SELECTION_ROOM_TAKEN');
    expect(ErrorEnvelope.parse(no.body).error.details).toEqual({ room_name: 'Living room' });
    // Nothing was written by the refusal, the asset included.
    expect((await list()).selections.map((s) => s.id)).toEqual([a.selection_id]);
    const b = await choose({ redesign_version_id: second, replace: true });
    const roles = Object.fromEntries(b.list.selections.map((s) => [s.id, s.role]));
    expect(roles).toEqual({ [a.selection_id]: 'concept', [b.selection_id]: 'selected' });
  });

  it('never has two chosen for a room, whole home included, over 20 replacements (AC-2)', async () => {
    const versions = [await design(owner), await design(owner), await design(owner)];
    const rooms = [null, 't:living'];
    for (let i = 0; i < 20; i += 1) {
      const res = await api('post', base(), i % 3 ? owner : editor, {
        redesign_version_id: versions[(i * 7) % 3],
        room_key: rooms[i % 2],
        replace: true,
      });
      // The editor cannot read the owner's own version, so only the owner's writes land.
      expect(res.status).toBe(i % 3 ? res.status : 404);
      const bad = await h.db.sql`
        SELECT 1 FROM project_ai_selections WHERE role = 'selected' AND removed_at IS NULL
         GROUP BY home_project_id, coalesce(room_key, '') HAVING count(*) > 1`;
      expect(bad).toHaveLength(0);
    }
    const two = await Promise.all(
      versions.slice(0, 2).map((v) =>
        api('post', base(), owner, {
          redesign_version_id: v,
          room_key: 't:dining',
          replace: true,
        }),
      ),
    );
    expect(two.every((r) => r.status < 300)).toBe(true);
    const chosen = (await list()).selections.filter(
      (s) => s.room_key === 't:dining' && s.role === 'selected',
    );
    expect(chosen).toHaveLength(1);
  });

  it('leaves exactly one chosen per room after each of 20 replacements in a random order (AC-2)', async () => {
    const versions = [await design(owner), await design(owner), await design(owner)];
    const rooms = [null, 't:living', 't:kitchen_modular', 't:dining'];
    // A fixed seed, so a failure can be run again.
    let seed = 20261224;
    const pick = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
    const last = new Map<string, string>();
    for (let i = 0; i < 20; i += 1) {
      const room = rooms[pick(97) % rooms.length]!;
      const version = versions[pick(89) % versions.length]!;
      const r = await api('post', base(), owner, {
        redesign_version_id: version,
        room_key: room,
        replace: true,
      });
      expect(r.status).toBeLessThan(300);
      last.set(room ?? '', version);
      const rows = await h.db.sql<{ room: string; versions: string[] }[]>`
        SELECT coalesce(s.room_key, '') AS room, array_agg(a.redesign_version_id::text) AS versions
          FROM project_ai_selections s JOIN project_assets a ON a.id = s.asset_id
         WHERE s.home_project_id = ${projectId} AND s.role = 'selected' AND s.removed_at IS NULL
         GROUP BY 1`;
      expect(new Map(rows.map((x) => [x.room, x.versions]))).toEqual(
        new Map([...last].map(([k, v]) => [k, [v]])),
      );
    }
    expect(last.size).toBeGreaterThan(1);
    // AI-12 AC-1: every picture filed on the project, chosen or replaced since, keeps its label.
    const [saved] = await h.db.sql<{ n: number; labelled: number }[]>`
      SELECT count(*)::int AS n, count(*) FILTER (WHERE label_key = 'ai_concept')::int AS labelled
        FROM project_ai_selections WHERE home_project_id = ${projectId}`;
    expect(saved!.n).toBeGreaterThanOrEqual(10);
    expect(saved!.labelled).toBe(saved!.n);
  });

  it('refuses a picture being checked, held, not Tatva AI, of another project or another person', async () => {
    const other = HomeProjectDetail.parse(
      (await api('post', '/home-projects', owner, { name: 'Second home' }).expect(201)).body,
    ).id;
    const cases: [string, number, string][] = [
      [await design(owner, { moderation: 'pending' }), 409, 'AI_OUTPUT_UNDER_REVIEW'],
      [await design(owner, { moderation: 'flagged' }), 409, 'AI_OUTPUT_UNDER_REVIEW'],
      [await design(owner, { ai: false }), 422, 'ASSET_KIND_MISMATCH'],
      [await design(owner, { homeProject: other }), 422, 'ASSET_KIND_MISMATCH'],
      [await design(outsider), 404, 'PROJECT_NOT_FOUND'],
    ];
    const before = await h.db.sql`SELECT count(*)::int AS n FROM project_assets`;
    for (const [v, status, code] of cases) {
      const res = await api('post', base(), owner, { redesign_version_id: v });
      expect([res.status, codeOf(res.body)]).toEqual([status, code]);
    }
    expect(await h.db.sql`SELECT count(*)::int AS n FROM project_assets`).toEqual(before);
    const room = await api('post', base(), owner, {
      redesign_version_id: await design(owner),
      room_key: 'r:nowhere',
    });
    expect(room.status).toBe(400);
  });

  it('stops showing a picture taken down later, and the record says so', async () => {
    const version = await design(owner);
    await choose({ redesign_version_id: version });
    await h.db.sql`UPDATE files SET moderation_status = 'flagged'
                    WHERE id = (SELECT file_id FROM redesign_versions WHERE id = ${version})`;
    expect((await list()).selections[0]).toMatchObject({ available: false, file_id: null });
    const brain = ProjectBrain.parse(
      (await api('get', `/home-projects/${projectId}/brain`, owner).expect(200)).body,
    );
    expect(brain.finishes).toEqual([]);
  });
});

describe('changing and removing', () => {
  it('moves to another room, keeps a note to its writer, and promotes a concept', async () => {
    const a = await choose({ redesign_version_id: await design(owner), role: 'concept' });
    const moved = AiSelectionWrite.parse(
      (
        await api('patch', `${base()}/${a.selection_id}`, editor, {
          room_key: 't:dining',
          role: 'selected',
          note: 'For the table',
        }).expect(200)
      ).body,
    );
    expect(moved.list.selections[0]).toMatchObject({
      room_name: 'Dining',
      role: 'selected',
      note: 'For the table',
    });
    const [row] = await h.db.sql<{ note_by: string }[]>`SELECT note_by FROM project_ai_selections`;
    expect(row!.note_by).toBe(editor.userId);
  });

  it('stays chosen when the same picture moves onto the room where it is already chosen', async () => {
    const version = await design(owner);
    const dining = await choose({ redesign_version_id: version, room_key: 't:dining' });
    for (const patch of [{}, { role: 'selected' }]) {
      const living = await choose({
        redesign_version_id: version,
        room_key: 't:living',
        role: 'concept',
      });
      const res = await api('patch', `${base()}/${living.selection_id}`, owner, {
        room_key: 't:dining',
        ...patch,
      });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const w = AiSelectionWrite.parse(res.body);
      expect(w.selection_id).toBe(dining.selection_id);
      expect(w.list.selections).toHaveLength(1);
      expect(w.list.selections[0]).toMatchObject({ room_key: 't:dining', role: 'selected' });
    }
  });

  it('removes at once, and undo brings it back unless the room is taken by then', async () => {
    const a = await choose({ redesign_version_id: await design(owner) });
    await api('delete', `${base()}/${a.selection_id}`, owner).expect(204);
    expect((await list()).selections).toEqual([]);
    const back = AiSelectionWrite.parse(
      (await api('post', `${base()}/${a.selection_id}/undo`, owner).expect(200)).body,
    );
    expect(back.list.selections[0]).toMatchObject({ id: a.selection_id, role: 'selected' });
    await api('delete', `${base()}/${a.selection_id}`, owner).expect(204);
    await choose({ redesign_version_id: await design(owner) });
    const late = AiSelectionWrite.parse(
      (await api('post', `${base()}/${a.selection_id}/undo`, owner).expect(200)).body,
    );
    expect(late.list.selections.find((s) => s.id === a.selection_id)!.role).toBe('concept');
    await api('delete', `${base()}/${a.selection_id}`, owner).expect(204);
    await h.db.sql`UPDATE project_ai_selections SET removed_at = now() - interval '31 days'
                    WHERE id = ${a.selection_id}`;
    await api('post', `${base()}/${a.selection_id}/undo`, owner).expect(404);
  });

  it('refuses an undo that would pass the limit', async () => {
    const a = await choose({ redesign_version_id: await design(owner) });
    await api('delete', `${base()}/${a.selection_id}`, owner).expect(204);
    await h.db.sql`
      INSERT INTO project_ai_selections
        (home_project_id, asset_id, room_key, room_name, role, source_run_id, label_key, created_by)
      SELECT home_project_id, asset_id, 'r:fill-' || n, 'Fill', 'concept', source_run_id, label_key,
             created_by
        FROM project_ai_selections, generate_series(1, ${AI_SELECTION_LIMIT}::int) n
       WHERE id = ${a.selection_id}`;
    const res = await api('post', `${base()}/${a.selection_id}/undo`, owner);
    expect(res.body.error.code).toBe('AI_SELECTION_LIMIT_REACHED');
    await h.db.sql`DELETE FROM project_ai_selections WHERE room_key LIKE 'r:fill-%'`;
    await api('post', `${base()}/${a.selection_id}/undo`, owner).expect(200);
    await api('delete', `${base()}/${a.selection_id}`, owner).expect(204);
  });
});

describe('who may read and write (AC-5)', () => {
  it('owner and editor write, viewer reads, professional and outsider see nothing', async () => {
    const mine = await choose({ redesign_version_id: await design(owner) });
    const theirs = await choose(
      { redesign_version_id: await design(editor), room_key: 't:dining' },
      201,
      editor,
    );
    expect(theirs.list.can_edit).toBe(true);
    const seen = await list(viewer);
    expect([seen.can_edit, seen.selections.length]).toEqual([false, 2]);
    for (const who of [viewer, outsider, pro]) {
      const version = await design(who);
      for (const res of [
        await api('post', base(), who, { redesign_version_id: version }),
        await api('patch', `${base()}/${mine.selection_id}`, who, { note: 'x' }),
        await api('delete', `${base()}/${mine.selection_id}`, who),
        await api('post', `${base()}/${mine.selection_id}/undo`, who),
      ])
        expect(res.status).toBe(404);
    }
    for (const who of [outsider, pro]) await api('get', base(), who).expect(404);
    await request(server()).get(`/api/v1${base()}`).expect(401);
  });

  it('the worker has no way to make a choice', async () => {
    const [grant] = await h.db.sql<{ ins: boolean; del: boolean }[]>`
      SELECT has_table_privilege('tatva_worker', 'project_ai_selections', 'INSERT') AS ins,
             has_table_privilege('tatva_worker', 'project_ai_selections', 'DELETE') AS del`;
    expect(grant).toEqual({ ins: false, del: true });
    // Five real tries as the worker, each for a picture already filed on the project.
    await choose({ redesign_version_id: await design(owner) });
    const [filed] = await h.db.sql<{ id: string }[]>`
      SELECT asset_id AS id FROM project_ai_selections WHERE home_project_id = ${projectId}`;
    for (const room of ['t:kitchen_modular', 't:dining', 't:balcony', 't:utility', 't:pooja']) {
      await expect(
        h.db.sql.begin(async (tx) => {
          await tx`SET LOCAL ROLE tatva_worker`;
          await tx`INSERT INTO project_ai_selections
                     (home_project_id, asset_id, room_key, room_name, role, label_key, created_by)
                   VALUES (${projectId}, ${filed!.id}, ${room}, 'A room', 'selected', 'ai_concept',
                           ${owner.userId})`;
        }),
      ).rejects.toThrow(/permission denied for table project_ai_selections/);
    }
  });

  it('puts one generated line in the Brain for the household only, and no approval', async () => {
    await choose({ redesign_version_id: await design(owner) });
    const brain = async (who: Who) =>
      ProjectBrain.parse(
        (await api('get', `/home-projects/${projectId}/brain`, who).expect(200)).body,
      );
    expect((await brain(viewer)).finishes[0]).toMatchObject({
      text: expect.stringMatching(/^Living room: Tatva AI concept chosen, \d+ \w+ \d{4}$/),
      evidence: 'generated',
    });
    expect((await brain(pro)).finishes).toEqual([]);
    const approvals = (await api('get', `/home-projects/${projectId}/approvals`, owner).expect(200))
      .body as { data: unknown[] };
    expect(approvals.data.map((a) => Approval.parse(a))).toEqual([]);
  });

  it('counts for the Concept step at once, and the Brain page says what was chosen (INT-07 FR-2, FR-4)', async () => {
    await setFlag('features.mvx_brain_panel', true);
    const concept = async (who: Who = owner) =>
      ProjectJourney.parse(
        (await api('get', `/home-projects/${projectId}/journey`, who).expect(200)).body,
      ).stages.find((s) => s.key === 'concept')!;
    const selections = async (who: Who = owner) =>
      BrainPanel.parse(
        (await api('get', `/home-projects/${projectId}/brain-panel`, who).expect(200)).body,
      ).sections.find((s) => s.key === 'selections')?.items ?? [];
    expect((await concept()).state).not.toBe('done');

    const version = await design(owner);
    const { selection_id } = await choose({ redesign_version_id: version });
    expect(await concept()).toMatchObject({ state: 'done' });
    expect((await concept()).counts).toContain('1 chosen');
    const lines = await selections();
    expect(lines[0]).toMatchObject({
      text: expect.stringMatching(/^Living room: Tatva AI concept chosen, /),
      detail: 'Modern warm, version 1. Tatva AI concept, not measured',
      evidence: 'generated',
    });
    expect(lines.filter((l) => l.text.startsWith('Modern warm'))).toHaveLength(
      (
        await h.db.sql`SELECT 1 FROM project_assets a
         JOIN redesign_versions v ON v.id = a.redesign_version_id
        WHERE a.project_id = ${projectId} AND a.deleted_at IS NULL AND v.id <> ${version}`
      ).length,
    );
    expect((await selections(pro)).filter((l) => l.evidence === 'generated')).toEqual([]);

    // The same design approved as well is still one choice.
    await h.db.sql`UPDATE design_projects SET approved_redesign_version_id = ${version},
                          approved_by_user_id = owner_user_id, approved_at = now(),
                          home_project_id = ${projectId}
                    WHERE id = (SELECT project_id FROM redesign_versions WHERE id = ${version})`;
    expect((await concept()).counts).toContain('1 chosen');
    await h.db.sql`UPDATE design_projects SET approved_redesign_version_id = NULL,
                          approved_by_user_id = NULL, approved_at = NULL
                    WHERE home_project_id = ${projectId}`;

    // Off, or removed: no longer counted.
    await setFlag('features.mvx_ai_project_records', false);
    expect((await concept()).state).not.toBe('done');
    await setFlag('features.mvx_ai_project_records', true);
    await api('delete', `${base()}/${selection_id}`, owner).expect(204);
    expect((await concept()).state).not.toBe('done');
    await setFlag('features.mvx_brain_panel', false);
  });
});
