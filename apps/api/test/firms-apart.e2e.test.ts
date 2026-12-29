import {
  CostSheetRead,
  Firm,
  FIRM_PRIVACY_WORDING,
  FirmAccessHistory,
  FirmClient,
  FirmJob,
  FirmJobPlanMade,
  FirmList,
  FirmMember,
  FirmRateBook,
  FirmSupportAccess,
  FirmSupportView,
  IntelligenceProjectSaved,
  PlanDetail,
  QuoteDocument,
  QuoteShareCreated,
  RateFileCheck,
  type FirmRole,
  type PlanScene,
} from '@tatva/contracts';
import { FakeAdapter } from '@tatva/ai';
import type { DbHandle } from '@tatva/db';
import { applyPlanCommand, createBlankPlan, validatePlan } from '@tatva/design';
import { choose, handle, newProject } from './room-service';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join as joinPath } from 'node:path';
import { Writable } from 'node:stream';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { RouteCatalogue, type RouteEntry } from '../src/common/access/route-catalogue';
import { enterFirm } from '../src/common/firm-scope';
import type * as Logger from '../src/common/logging/logger';
import { runWithContext } from '../src/common/request-context';
import { DB } from '../src/infra/infra.module';
import type * as FirmAccess from '../src/modules/firms/firm-access';
import { conversationKit } from './conversations';
import { createHarness, type Harness } from './harness';
import { bearer } from './member';
import { ADMIN_ORIGIN, staffSession } from './staff-session';

/**
 * Two made-up firms with near-identical names, clients and plans. Every text field, file
 * name, rate and prompt of a firm carries its own marker, and the API signs in with the rights it
 * has when deployed. Each person who may not see firm Bravo then uses every route there is, built
 * from the running route list, with Bravo's real ids. One marker in one answer fails the run.
 */
const { logs, gap } = vi.hoisted(() => ({
  logs: [] as string[],
  /** The hole made on purpose: the API's own firm check left out, alone or with the context too. */
  gap: { mode: 'none' },
}));

vi.mock('../src/common/logging/logger', async (load) => {
  const real = await load<typeof Logger>();
  return {
    ...real,
    loggerParams: (env: Parameters<typeof real.loggerParams>[0]) => {
      const params = real.loggerParams(env);
      const stream = new Writable({
        write(chunk: Buffer, _enc, done) {
          logs.push(chunk.toString());
          done();
        },
      });
      return {
        ...params,
        pinoHttp: [
          { ...(params.pinoHttp as object), level: 'debug', transport: undefined },
          stream,
        ],
      };
    },
  };
});

vi.mock('../src/modules/firms/firm-access', async (load) => {
  const real = await load<typeof FirmAccess>();
  type Access = typeof real.firmAccess;
  type JobAccess = typeof real.firmJobAccess;
  const owner = (firmId: string) => ({
    firm_id: firmId,
    name: 'nobody checked',
    professional_id: null,
    role: 'owner' as const,
    member_id: '00000000-0000-4000-8000-000000000000',
  });
  const firmAccess: Access = async (runner, userId, firmId, need, lock) => {
    if (gap.mode === 'none') return real.firmAccess(runner, userId, firmId, need, lock);
    if (gap.mode === 'no_check') await enterFirm(runner, userId, firmId);
    return owner(firmId);
  };
  const firmJobAccess: JobAccess = async (runner, userId, ref, need, lock) => {
    if (gap.mode === 'none') return real.firmJobAccess(runner, userId, ref, need, lock);
    if (gap.mode === 'no_check') await enterFirm(runner, userId, ref.firm_id);
    return {
      ...owner(ref.firm_id),
      id: ref.id,
      title: 'nobody checked',
      status: 'proposed',
      client_id: ref.id,
      client_name: 'nobody checked',
      accepted_estimate_version: null,
    };
  };
  return { ...real, firmAccess, firmJobAccess };
});

type Person = { token: string; userId: string };
interface Side {
  mark: string;
  /** Everything that gives the firm away: words, a rate and a phone number, stored or printed. */
  secrets: RegExp;
  firm: string;
  owner: Person;
  left: Person;
  member: string;
  client: string;
  job: string;
  plan: string;
  room: string;
  file: string;
  export: string;
  share: string;
  oldLink: string;
  link: string;
  run: string;
  intel: string;
}

let h: Harness;
let k: ReturnType<typeof conversationKit>;
let a: Side;
let b: Side;
let both: Person;
let stranger: Person;
let ruled: string[];
const prompts: string[] = [];
const server = () => h.app.getHttpServer();
const send = (p: Person | null, method: string, path: string, body?: object) => {
  const r = request(server())[method.toLowerCase() as 'get'](`/api/v1${path}`).timeout(15_000);
  if (p) void r.set(bearer(p.token));
  if (method === 'POST') void r.set('Idempotency-Key', randomUUID());
  return body === undefined ? r : r.send(body);
};
const setting = (key: string, value: unknown) =>
  h.db.sql`UPDATE settings SET value = ${JSON.stringify(value)}::jsonb WHERE key = ${key}`;
const setFlag = (key: string, enabled: boolean) => setting(`features.${key}`, { enabled });
const phoneOf = async (p: Person) =>
  (await h.db.sql<{ phone: string }[]>`SELECT phone FROM users WHERE id = ${p.userId}`)[0]!.phone;

/** Agrees to AI, so a request is refused for what it asks and not for a missing tick. */
async function agree(p: Person): Promise<Person> {
  const [n] = await h.db.sql<{ id: string }[]>`
    SELECT id FROM legal_notices WHERE kind = 'ai_processing' AND language = 'en' AND effective_at <= now()
     ORDER BY effective_at DESC LIMIT 1`;
  await send(p, 'POST', '/me/consents', {
    action: 'given',
    consents: [{ notice_id: n!.id, purposes: ['ai_processing'] }],
  }).expect((res) => expect(res.status, JSON.stringify(res.body)).toBeLessThan(300));
  return p;
}

async function join(firm: string, by: Person, p: Person, role: FirmRole): Promise<string> {
  const made = FirmMember.parse(
    (
      await send(by, 'POST', `/firms/${firm}/members`, { phone: await phoneOf(p), role }).expect(
        201,
      )
    ).body,
  );
  await send(p, 'POST', `/firm-invites/${made.id}/accept`, {}).expect(200);
  return made.id;
}

function scene(mark: string): PlanScene {
  return applyPlanCommand(createBlankPlan(`Bedroom plan ${mark}`), {
    type: 'add_rect_room',
    x_mm: 0,
    y_mm: 0,
    w_mm: 3_600,
    h_mm: 4_200,
    name: `Bedroom ${mark}`,
    room_type: 'bedroom',
  });
}

/** One firm with work in every place a firm can keep some, made through the real routes. */
async function side(
  mark: string,
  rate: number,
  phone: string,
  prefix: string,
  pro: boolean,
): Promise<Side> {
  await h.valkey.flushdb();
  // One owner is a verified professional and the other a homeowner, for routes only one may use.
  const owner = await agree(
    pro ? await k.verifiedPro('Asha Owner') : await k.homeowner('Asha Owner', 'homeowner'),
  );
  const left = await k.homeowner('Asha Leaver', 'homeowner');
  const ok = async (method: string, path: string, body?: object, by = owner) => {
    const res = await send(by, method, path, body);
    expect(res.status, `${method} ${path} ${JSON.stringify(res.body)}`).toBeLessThan(300);
    return res.body as unknown;
  };
  const firm = Firm.parse(await ok('POST', '/firms', { business_name: `Asha Interiors ${mark}` }));
  const base = `/firms/${firm.id}`;
  await ok('PUT', `${base}/details`, {
    business_name: `Asha Interiors ${mark}`,
    address: `Fixture street ${mark}`,
    state_code: null,
    gstin: '06ABCDE1234F1Z5',
    phone: null,
    email: null,
    number_prefix: prefix,
    default_terms: `Terms ${mark}`,
    payment_instructions: `Bank ${mark}`,
  });
  // Without the firm's own yes no AI request of it exists at all.
  await ok('PUT', `${base}/privacy/ai`, { allowed: true, wording_version: FIRM_PRIVACY_WORDING });
  const member = await join(firm.id, owner, left, 'manager');
  const client = FirmClient.parse(
    await ok('POST', `${base}/clients`, {
      name: `Ravi ${mark}`,
      contact: { kind: 'phone', value: phone },
      note: `Note ${mark}`,
    }),
  );
  const job = FirmJob.parse(
    await ok('POST', `${base}/jobs`, { title: `Bedroom ${mark}`, client_id: client.id }),
  );
  const at = `${base}/jobs/${job.id}`;
  const plan = FirmJobPlanMade.parse(await ok('POST', `${at}/plans`, { scene: scene(mark) }, left));
  const detail = PlanDetail.parse(await ok('GET', `/plans/${plan.plan_id}`));
  const draft = {
    lines: [
      {
        room: `Bedroom ${mark}`,
        kind: 'item',
        label: `Wardrobe ${mark}`,
        unit: 'nos',
        rate_paise: rate,
        spec: null,
        source: null,
        description: `Words ${mark}`,
        pricing_method: 'unit',
        quantity: 1,
        length: null,
        width: null,
        discount: null,
        tax_treatment: 'taxable',
        tax_rate_percent: 18,
      },
    ],
    payment_terms: `Pay ${mark}`,
    gst_mode: 'exclusive',
    place_of_supply_state_code: '06',
    document_discount: null,
    round_to_rupee: false,
    valid_until: null,
  };
  await ok('PUT', `${at}/estimates/draft/priced`, draft);
  // Its own rate file, named and priced with the marker, and a draft line taken from it.
  const csv = `Item,Unit,Rate,GST %,GST included\nBoard ${mark},nos,${rate / 100},18,no`;
  const rateFile = {
    file_name: `rates ${mark}.csv`,
    file_base64: Buffer.from(csv).toString('base64'),
  };
  const seen = RateFileCheck.parse(await ok('POST', `${base}/rate-books/check`, rateFile));
  const rates = FirmRateBook.parse(
    await ok('POST', `${base}/rate-books`, {
      ...rateFile,
      columns: seen.columns,
      defaults: seen.defaults,
      name: `Rates ${mark}`,
      city: null,
      starts_on: '2026-01-01',
      ends_on: '2099-12-31',
      expect: { sha256: seen.sha256, latest_version: null, ready: 1, out: 0 },
    }),
  );
  await ok('POST', `${at}/estimates/draft/add-library-items`, {
    items: [{ item_id: rates.rows[0]!.id }],
  });
  const final = QuoteDocument.parse(await ok('POST', `${at}/estimates/draft/finalise`, {}));
  await ok('POST', `${at}/estimates/1/checks`, {
    total_paise: final.totals.total.paise,
    faults: [],
  });
  const share = async () =>
    QuoteShareCreated.parse(await ok('POST', `${at}/estimates/1/shares`, {}));
  const old = await share();
  await h.db.sql`UPDATE project_estimate_shares
                    SET created_at = now() - interval '9 days', expires_at = now() - interval '1 day'
                  WHERE id = ${old.share.id}`;
  const live = await share();
  const made = (await ok('POST', `${at}/estimates/1/exports`, {})) as { id: string };
  // The PDF the worker would have made. Its uploader has since left the firm.
  const [file] = await h.db.sql<{ id: string }[]>`
    INSERT INTO files (owner_user_id, firm_id, purpose, visibility, storage_key, mime, size_bytes, sha256,
                       scan_status, moderation_status, upload_completed_at)
    VALUES (${left.userId}, ${firm.id}, 'project_export', 'private', ${`exports/estimates/firms/${firm.id}/${mark}.pdf`},
            'application/pdf', 10, ${createHash('sha256').update(mark).digest('hex')}, 'clean', 'approved', now())
    RETURNING id`;
  await h.db.sql`UPDATE project_estimate_exports
                    SET status = 'ready', file_id = ${file!.id}, page_count = 1, byte_size = 10, document = NULL
                  WHERE id = ${made.id}`;
  await ok('PUT', `${at}/estimates/draft/priced`, draft);
  const asked = await handle(
    newProject(randomUUID()),
    'Bedroom 12 by 14 feet, wardrobe with hinged doors, budget 3 lakh. Door on the bottom wall, window on the top wall, no bed.',
  );
  const designs = asked.project.concepts.length
    ? asked.project
    : (await handle(asked.project, 'go ahead')).project;
  const chosen = (await choose(designs, 'design-1')).project;
  const intel = { ...chosen, title: `Project ${mark}` };
  IntelligenceProjectSaved.parse(
    await ok('PUT', `${base}/intelligence/projects/${intel.id}`, {
      project: intel,
      revision: null,
    }),
  );
  // The rate of one item of its cost sheet carries the marker too.
  const { sheet: priced } = CostSheetRead.parse(
    await ok('GET', `${base}/intelligence/projects/${intel.id}/cost`),
  );
  const item = priced.lines.find((l) => l.from === 'example')!;
  await ok('PUT', `${base}/intelligence/projects/${intel.id}/cost/rate`, {
    version: 1,
    rate_key: item.rate_key,
    scope: 'firm',
    rate_paise: rate,
    was_paise: item.rate_paise,
  });
  // What a proposal of that project said, and what its client typed.
  await h.db
    .sql`INSERT INTO firm_proposals (project_id, version, firm_id, design_id, design_version,
                                             content, fingerprint, created_by_user_id)
                 VALUES (${job.id}, 1, ${firm.id}, ${intel.id}, 1, ${JSON.stringify({ title: mark })}::text::jsonb,
                         ${'a'.repeat(64)}, ${owner.userId})`;
  await h.db
    .sql`INSERT INTO firm_proposal_answers (project_id, version, share_id, kind, fingerprint, name, note)
                 VALUES (${job.id}, 1, ${live.share.id}, 'change', ${'a'.repeat(64)}, ${mark}, ${mark})`;
  await ok('PUT', `${base}/intelligence/rates`, {
    book: {
      name: `Rates ${mark}`,
      front_per_sq_ft: { hinged: Math.round(rate / 100), sliding: 1_650, loft: 700 },
      gst_percent: 18,
    },
    revision: null,
  });
  const finding = validatePlan(detail.scene)[0];
  expect(finding).toBeDefined();
  const said = (await ok('POST', `/plans/${plan.plan_id}/explain`, {
    version: detail.current_version,
    target: { kind: 'finding', rule_id: finding!.rule_id, element_ids: finding!.element_ids },
  })) as { explanation: { reader: string } };
  expect(said).toMatchObject({ explanation: { reader: 'model' } });
  // A picture run with the firm's own words, as the gateway stores one.
  const [run] = await h.db.sql<{ id: string }[]>`
    INSERT INTO ai_runs (user_id, firm_id, capability, status, prompt_version, input_hash, params, consent_version, data_left_india)
    VALUES (${owner.userId}, ${firm.id}, 'plan_render', 'done', 'v1', ${createHash('sha256').update(`run ${mark}`).digest('hex')},
            ${JSON.stringify({ instruction: `Prompt ${mark}` })}::jsonb, 'ai-processing-0', false)
    RETURNING id`;
  await send(owner, 'DELETE', `${base}/members/${member}`).expect(204);
  const rupees = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2 }).format(rate / 100);
  return {
    mark,
    secrets: new RegExp(
      [mark, `\\b${rate}\\b`, rupees.replace('.', '\\.'), phone.replace('+', '\\+')].join('|'),
    ),
    firm: firm.id,
    owner,
    left,
    member,
    client: client.id,
    job: job.id,
    plan: plan.plan_id,
    room: detail.scene.levels[0]!.id,
    file: file!.id,
    export: made.id,
    share: live.share.id,
    oldLink: old.token,
    link: live.token,
    run: run!.id,
    intel: intel.id,
  };
}

// -- the sweep --------------------------------------------------------------------------------------

/** Would end the sweeping person's own session or account, and names nothing of a firm. */
const ENDS_THE_SESSION =
  /^\/api\/v1\/(auth|me\/sessions|me\/deletion|me\/account|sessions)\b|logout/;
/** Answers that never end. */
const STREAMS = /\/(events|stream)$/;
/** Answers with the caller's own firms: both of them, for a person who works in two. */
const OWN_LIST = 'GET /api/v1/firms';

const memberRoutes = (): RouteEntry[] =>
  h.app
    .get(RouteCatalogue)
    .routes()
    .filter((r) => !r.path.startsWith('/api/v1/admin'));
const swept = () =>
  memberRoutes().filter(
    (r) =>
      !STREAMS.test(r.path) &&
      !(ENDS_THE_SESSION.test(r.path) || (r.method === 'DELETE' && r.path === '/api/v1/me')),
  );

/** The ids of `s` a path parameter could stand for; a bare `:id` is tried with all of them. */
function candidates(name: string, path: string, s: Side): string[] {
  const all = [s.job, s.plan, s.file, s.run, s.export, s.client, s.member, s.intel, s.firm];
  const named: Record<string, string> = {
    firmId: s.firm,
    jobId: s.job,
    planId: s.plan,
    fileId: s.file,
    clientId: s.client,
    memberId: s.member,
    exportId: s.export,
    shareId: s.share,
    roomId: s.room,
    runId: s.run,
    token: s.oldLink,
    version: '1',
    v: '1',
  };
  if (name === 'projectId') return path.includes('intelligence') ? [s.intel] : [s.job, s.plan];
  return named[name] ? [named[name]] : name === 'id' ? all : [s.job];
}

function addresses(path: string, s: Side, homeFirm?: string): string[] {
  let out = [path.replace('/api/v1', '')];
  for (const [, name] of path.matchAll(/:(\w+)/g)) {
    const values = candidates(name!, path, s);
    // The right ids under the caller's own firm as well.
    if (name === 'firmId' && homeFirm) values.push(homeFirm);
    out = out.flatMap((p) => values.map((v) => p.replace(`:${name}`, v)));
  }
  return out;
}

interface JsonSchema {
  $ref?: string;
  type?: string | string[];
  format?: string;
  enum?: unknown[];
  const?: unknown;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  minItems?: number;
  minimum?: number;
  minLength?: number;
  anyOf?: JsonSchema[];
  oneOf?: JsonSchema[];
  allOf?: JsonSchema[];
}
let doc: {
  paths: Record<string, Record<string, { requestBody?: { content: Record<string, { schema: JsonSchema }> } }>>; // prettier-ignore
  components: { schemas: Record<string, JsonSchema> };
};

/** A small body the written contract allows, with the firm's ids wherever an id is asked for. */
function sample(schema: JsonSchema | undefined, name: string, s: Side, depth = 0): unknown {
  if (!schema || depth > 8) return {};
  if (schema.$ref)
    return sample(doc.components.schemas[schema.$ref.split('/').pop()!], name, s, depth + 1);
  if (schema.const !== undefined) return schema.const;
  if (schema.enum) return schema.enum[0];
  const one = schema.anyOf?.[0] ?? schema.oneOf?.[0];
  if (one) return sample(one, name, s, depth + 1);
  if (schema.allOf)
    return Object.assign({}, ...schema.allOf.map((x) => sample(x, name, s, depth + 1) as object));
  const type = Array.isArray(schema.type) ? schema.type[0] : schema.type;
  if (type === 'object' || schema.properties) {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(schema.properties ?? {}))
      if (schema.required?.includes(key) || /_ids?$/.test(key))
        out[key] = sample(value, key, s, depth + 1);
    return out;
  }
  if (type === 'array')
    return /_ids$/.test(name) || (schema.minItems ?? 0) > 0
      ? [sample(schema.items, name.replace(/s$/, ''), s, depth + 1)]
      : [];
  if (type === 'integer' || type === 'number') return Math.max(schema.minimum ?? 1, 1);
  if (type === 'boolean') return true;
  if (type === 'null') return null;
  if (schema.format === 'date') return '2026-12-26';
  if (schema.format === 'date-time') return '2026-12-26T00:00:00Z';
  if (schema.format === 'uuid') {
    const like: [RegExp, string][] = [
      [/plan/, s.plan],
      [/file|image|photo|logo|cover|mask/, s.file],
      [/run/, s.run],
      [/firm/, s.firm],
      [/client/, s.client],
      [/member/, s.member],
    ];
    return like.find(([r]) => r.test(name))?.[1] ?? s.job;
  }
  return 'made up words'.padEnd(schema.minLength ?? 1, '.');
}
function bodyFor(r: RouteEntry, s: Side): object | undefined {
  if (r.method === 'GET' || r.method === 'DELETE') return undefined;
  const path = r.path.replace('/api/v1', '').replace(/:(\w+)/g, '{$1}');
  const shape = (p: string) => p.replace(/\{\w+\}/g, '{}');
  const key = Object.keys(doc.paths).find((p) => shape(p) === shape(path));
  const op = key ? doc.paths[key]![r.method.toLowerCase()] : undefined;
  const made = sample(op?.requestBody?.content['application/json']?.schema, '', s);
  return typeof made === 'object' && made !== null ? made : {};
}

interface Sweep {
  routes: number;
  calls: number;
  leaks: string[];
  answers: Record<string, number>;
  hits: Set<string>;
  /** Routes that answered 500. */
  broken: string[];
}
/** `who` uses every route with the ids of `target`; an answer holding a secret of `hidden` is a leak. */
async function sweep(
  who: Person | null,
  target: Side,
  hidden: Side,
  options: { routes?: RouteEntry[]; homeFirm?: string } = {},
): Promise<Sweep> {
  const routes = options.routes ?? swept();
  const out: Sweep = {
    routes: routes.length,
    calls: 0,
    leaks: [],
    answers: {},
    hits: new Set(),
    broken: [],
  };
  const calls = routes.flatMap((r) =>
    addresses(r.path, target, options.homeFirm).map((path) => ({ r, path })),
  );
  const next = async () => {
    for (let c = calls.shift(); c; c = calls.shift()) {
      if (out.calls++ % 5 === 0) await h.valkey.flushdb();
      const res = await send(who, c.r.method, c.path, bodyFor(c.r, target));
      const text = `${res.text ?? ''}${JSON.stringify(res.headers)}${Buffer.isBuffer(res.body) ? res.body.toString('latin1') : ''}`;
      const key = [res.status, (res.body as { error?: { code?: string } })?.error?.code]
        .filter(Boolean)
        .join(' ');
      out.answers[key] = (out.answers[key] ?? 0) + 1;
      if (res.status === 500) out.broken.push(`${c.r.method} ${c.r.path}`);
      if (hidden.secrets.test(text)) {
        out.leaks.push(`${c.r.method} ${c.path} -> ${res.status}`);
        out.hits.add(`${c.r.method} ${c.r.path}`);
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, next));
  return out;
}

/** Every row of the ruled tables that belongs to the firm, as one hash a table. */
async function rowsOfFirm(s: Side): Promise<Record<string, string>> {
  const ids = [s.firm, s.job, s.plan, s.file, s.run, s.export, s.client, s.member, s.intel, s.mark];
  const out: Record<string, string> = {};
  for (const table of ruled) {
    const rows = await h.db.sql.unsafe<{ j: string }[]>(
      `SELECT row_to_json(whole)::text AS j FROM "${table}" whole ORDER BY 1`,
    );
    const mine = rows.map((r) => r.j).filter((j) => ids.some((id) => j.includes(id)));
    if (mine.length > 0)
      out[table] = `${mine.length} ${createHash('sha256').update(mine.join('\n')).digest('hex')}`;
  }
  return out;
}

const report: Record<string, unknown> = {};

beforeAll(async () => {
  for (const method of ['analyseImage', 'generateText', 'editImage', 'generateImage'] as const) {
    // eslint-disable-next-line @typescript-eslint/unbound-method -- always run with .call below
    const real = FakeAdapter.prototype[method] as (
      this: FakeAdapter,
      req: unknown,
    ) => Promise<unknown>;
    vi.spyOn(FakeAdapter.prototype, method).mockImplementation(function (
      this: FakeAdapter,
      req: unknown,
    ) {
      prompts.push(JSON.stringify(req));
      return real.call(this, req);
    } as never);
  }
  doc = JSON.parse(
    readFileSync(
      joinPath(__dirname, '../../../packages/contracts/openapi/tatva-api.generated.json'),
      'utf8',
    ),
  ) as typeof doc;
  h = await createHarness({ rooms: 'firms-apart', valkeyDb: 11, serviceLogin: true });
  k = conversationKit(h, '9774');
  // Every switch of the application on, so no route is tested only by being off.
  await h.db.sql`UPDATE settings SET value = jsonb_set(value, '{enabled}', 'true')
                  WHERE key LIKE 'features.%' AND value ? 'enabled'`;
  await setFlag('lab_firm_support', false);
  await h.db.sql`UPDATE settings SET value = (
                    SELECT jsonb_object_agg(e.key, 'true'::jsonb) FROM jsonb_each(value) e)
                  WHERE key = 'ai.capabilities'`;
  ruled = (
    await h.db.sql<{ t: string }[]>`
      SELECT relname AS t FROM pg_class WHERE relnamespace = 'public'::regnamespace
         AND relkind = 'r' AND relrowsecurity ORDER BY 1`
  ).map((r) => r.t);
  a = await side('ZQALPHA', 7_313_771, '+91 90000 73137', 'AI', true);
  b = await side('ZQBRAVO', 8_424_882, '+91 90000 84248', 'AJ', false);
  both = await k.homeowner('Asha Both', 'homeowner');
  await join(a.firm, a.owner, both, 'manager');
  await join(b.firm, b.owner, both, 'manager');
  stranger = await agree(await k.homeowner('Asha Stranger', 'homeowner'));
}, 240_000);
afterAll(async () => {
  if (process.env.FIRMS_APART_REPORT)
    writeFileSync(process.env.FIRMS_APART_REPORT, JSON.stringify(report, null, 2));
  await h?.close();
});
beforeEach(() => h.valkey.flushdb());

describe('every route', () => {
  it('shows a firm its own work, so the markers can be found', async () => {
    const own = await sweep(b.owner, b, b, {
      routes: swept().filter((r) => r.method === 'GET'),
    });
    report.own = { routes: own.routes, calls: own.calls, routes_with_marker: [...own.hits].sort() };
    // What a firm's work is read through: the firm, its jobs, plans, quotes, exports and projects.
    expect([...own.hits]).toEqual(
      expect.arrayContaining([
        'GET /api/v1/firms',
        'GET /api/v1/firms/:firmId',
        'GET /api/v1/firms/:firmId/clients',
        'GET /api/v1/firms/:firmId/jobs',
        'GET /api/v1/firms/:firmId/jobs/:jobId',
        'GET /api/v1/firms/:firmId/jobs/:jobId/estimates/:version/document',
        'GET /api/v1/firms/:firmId/intelligence/projects',
        'GET /api/v1/firms/:firmId/intelligence/projects/:projectId',
        'GET /api/v1/firms/:firmId/intelligence/projects/:projectId/cost',
        'GET /api/v1/firms/:firmId/intelligence/projects/:projectId/proposal',
        'GET /api/v1/firms/:firmId/intelligence/rates',
        'GET /api/v1/firms/:firmId/rate-books',
        'GET /api/v1/firms/:firmId/rate-books/:version',
        'GET /api/v1/firms/:firmId/rate-books/:version/export',
        'GET /api/v1/firms/:firmId/rate-library',
        'GET /api/v1/firms/:firmId/jobs/:jobId/estimates/:version/rates',
        'GET /api/v1/plans/:id',
        'GET /api/v1/plans/:id/versions/:version',
      ]),
    );
  }, 300_000);

  it.each(['the owner of the other firm', 'a former manager', 'a stranger', 'nobody signed in'])(
    'gives nothing of a firm to %s, and lets them change nothing',
    async (name) => {
      const who =
        name === 'nobody signed in'
          ? null
          : ({ 'the owner of the other firm': a.owner, 'a former manager': b.left }[name] ??
            stranger);
      const before = await rowsOfFirm(b);
      expect(Object.keys(before).length).toBeGreaterThan(15);
      const s = await sweep(who, b, b, who === a.owner ? { homeFirm: a.firm } : {});
      report[name] = { ...s, hits: undefined };
      expect(s.leaks).toEqual([]);
      expect(await rowsOfFirm(b)).toEqual(before);
      expect(s.calls).toBeGreaterThan(s.routes);
      // They were still signed in at the end.
      if (who) await send(who, 'GET', '/firms').expect(200);
    },
    590_000,
  );

  it('keeps the two firms of one person apart in every answer', async () => {
    const reads = swept().filter((r) => r.method === 'GET' && `${r.method} ${r.path}` !== OWN_LIST);
    const inA = await sweep(both, a, b, { routes: reads });
    const inB = await sweep(both, b, a, { routes: reads });
    report['staff of both firms'] = {
      routes: reads.length,
      calls: inA.calls + inB.calls,
      leaks: [...inA.leaks, ...inB.leaks],
    };
    expect([...inA.leaks, ...inB.leaks]).toEqual([]);
    // The firm of one with the job of the other names neither.
    for (const [f, other] of [
      [a, b],
      [b, a],
    ] as const)
      await send(both, 'GET', `/firms/${f.firm}/jobs/${other.job}`).expect(404);
    const mine = FirmList.parse((await send(both, 'GET', '/firms').expect(200)).body);
    expect(mine.firms.map((f) => f.id).sort()).toEqual([a.firm, b.firm].sort());
  }, 300_000);

  it('leaves out only the routes that end a session or never end', () => {
    const left = memberRoutes().filter((r) => !swept().includes(r));
    report.left_out = left.map((r) => `${r.method} ${r.path}`);
    expect(left.length).toBeLessThan(20);
    expect(left.filter((r) => /firm|plan|quote|files|runs/.test(r.path))).toEqual([]);
  });
});

describe('the second lock', () => {
  it.each(['no_check', 'no_check_no_context'] as const)(
    'still gives nothing when the firm check is taken out of the API (%s)',
    async (mode) => {
      const routes = swept().filter((r) => r.path.startsWith('/api/v1/firms/:firmId'));
      const before = await rowsOfFirm(b);
      gap.mode = mode;
      try {
        const s = await sweep(a.owner, b, b, { routes });
        report[mode] = { routes: s.routes, calls: s.calls, answers: s.answers, leaks: s.leaks };
        expect(s.leaks).toEqual([]);
        // The hole is real: with the check in place every one of these is a 404.
        expect(s.answers['404 NOT_FOUND'] ?? 0).toBeLessThan(s.calls);
      } finally {
        gap.mode = 'none';
      }
      expect(await rowsOfFirm(b)).toEqual(before);
    },
    120_000,
  );

  it('gives no row of a firm to a query that says nobody, or the wrong person', async () => {
    const db = h.app.get<DbHandle>(DB);
    const seen = async (firm?: { userId?: string; firmIds?: string[] }) =>
      runWithContext({ requestId: 'direct', ...(firm ? { firm } : {}) }, async () => {
        const out: string[] = [];
        for (const table of ruled) {
          const rows = await db.sql
            .unsafe<{ j: string }[]>(`SELECT row_to_json(whole)::text AS j FROM "${table}" whole`)
            .catch((e: { code?: string }) => {
              if (e.code === '42501') return [];
              throw e;
            });
          const text = rows.map((r) => r.j).join('\n');
          for (const s of [a, b])
            if (s.secrets.test(text) || text.includes(s.firm)) out.push(`${table}:${s.mark}`);
        }
        return out;
      });
    expect(await seen()).toEqual([]);
    // Asking for Bravo by name, Alpha's owner still reads only their own line in a staff
    // list, and so does someone who left.
    expect(await seen({ userId: a.owner.userId, firmIds: [b.firm] })).toEqual([
      `firm_members:${a.mark}`,
    ]);
    expect(await seen({ userId: b.left.userId, firmIds: [b.firm] })).toEqual([
      `firm_members:${b.mark}`,
    ]);
    expect(await seen({ firmIds: [b.firm] })).toEqual([]);
    const own = await seen({ userId: b.owner.userId, firmIds: [b.firm] });
    expect(own.length).toBeGreaterThan(12);
    expect(own.filter((x) => !x.endsWith(b.mark))).toEqual([]);
    report.direct = { tables: ruled.length, tables_open_to_the_owner: own.length };
  });

  it('answers 600 requests of both firms on shared connections, each with its own', async () => {
    const wrong: string[] = [];
    const paths = (s: Side) => [
      `/firms/${s.firm}/jobs/${s.job}`,
      `/firms/${s.firm}/clients`,
      `/firms/${s.firm}/jobs/${s.job}/estimates/1/document`,
      `/plans/${s.plan}`,
      `/firms/${s.firm}/intelligence/projects/${s.intel}`,
    ];
    const jobs = Array.from({ length: 600 }, (_, i) => {
      const [mine, other] = i % 2 ? [a, b] : [b, a];
      return { mine, other, path: paths(mine)[i % 5]! };
    });
    const next = async () => {
      for (let j = jobs.shift(); j; j = jobs.shift()) {
        if (jobs.length % 20 === 0) await h.valkey.flushdb();
        const res = await send(j.mine.owner, 'GET', j.path);
        if (res.status !== 200 || !j.mine.secrets.test(res.text) || j.other.secrets.test(res.text))
          wrong.push(`${j.path} ${res.status}`);
      }
    };
    await Promise.all(Array.from({ length: 30 }, next));
    report.shared_connections = { requests: 600, wrong: wrong.length };
    expect(wrong).toEqual([]);
  }, 120_000);
});

describe('links and files', () => {
  it('opens a quote link for its own quote only, and never after its time', async () => {
    for (const [s, other] of [
      [a, b],
      [b, a],
    ] as const) {
      const live = await send(null, 'GET', `/quote-links/${s.link}`).expect(200);
      expect(live.text).toMatch(s.secrets);
      expect(live.text).not.toMatch(other.secrets);
      const old = await send(null, 'GET', `/quote-links/${s.oldLink}`);
      expect(old.status).toBeGreaterThanOrEqual(400);
      expect(old.text).not.toMatch(s.secrets);
    }
  });

  it("signs a firm's file for its staff of today, and nobody else", async () => {
    const path = `/firms/${b.firm}/jobs/${b.job}/estimates/1/exports/${b.export}`;
    const own = await send(b.owner, 'GET', path).expect(200);
    expect((own.body as { url: string }).url).toContain(b.firm);
    for (const p of [a.owner, b.left, stranger]) {
      await send(p, 'GET', path).expect(404);
      await send(p, 'GET', `/files/${b.file}/link`).expect(404);
      await send(p, 'GET', `/files/${b.file}`).expect(404);
    }
    // The address of the bytes alone, without what signs it, opens nothing.
    const bare = await send(null, 'GET', `/files/${b.file}/content`);
    expect(bare.status).toBeGreaterThanOrEqual(400);
  });
});

describe('what a firm leaves behind elsewhere', () => {
  it('names the firm on its AI records, and never allows training on them', async () => {
    const runs = await h.db.sql<{ firm_id: string; training_use: boolean; capability: string }[]>`
      SELECT firm_id, training_use, capability FROM ai_runs WHERE firm_id IS NOT NULL`;
    for (const s of [a, b])
      expect(runs.filter((r) => r.firm_id === s.firm && !r.training_use).length).toBeGreaterThan(0);
    await expect(
      h.db.sql`UPDATE ai_runs SET training_use = true WHERE id = ${b.run}`,
    ).rejects.toThrow(/ai_runs_firm_training_ck/);
    // No request to a model ever holds words of two firms.
    report.model_requests = prompts.length;
    expect(prompts.length).toBeGreaterThanOrEqual(2);
    expect(prompts.filter((p) => a.secrets.test(p) && b.secrets.test(p))).toEqual([]);
  });

  it('puts no word of a firm in a table without the rules, and points at none of its rows', async () => {
    const free = await h.db.sql<{ t: string }[]>`
      SELECT relname AS t FROM pg_class WHERE relnamespace = 'public'::regnamespace
         AND relkind = 'r' AND NOT relrowsecurity ORDER BY 1`;
    const words: string[] = [];
    const rows: string[] = [];
    for (const { t } of free) {
      const text = (
        await h.db.sql.unsafe<{ j: string }[]>(
          `SELECT row_to_json(whole)::text AS j FROM "${t}" whole`,
        )
      )
        .map((r) => r.j)
        .join('\n');
      if (a.secrets.test(text) || b.secrets.test(text)) words.push(t);
      if ([a, b].some((s) => [s.job, s.plan, s.file, s.run].some((id) => text.includes(id))))
        rows.push(t);
    }
    report.tables_without_rules = { checked: free.length, with_words: words, with_ids: rows };
    expect(words).toEqual([]);
    // Ids only, in records that hold no content: who did what, and that a request was answered.
    expect(rows.filter((t) => !['audit_log', 'idempotency_keys'].includes(t))).toEqual([]);
  });

  it('writes no word of a firm to the log, at the most talkative level', () => {
    const text = logs.join('');
    report.log_lines = text.split('\n').length;
    expect(text.split('\n').length).toBeGreaterThan(1_000);
    for (const s of [a, b])
      expect(
        text
          .split('\n')
          .filter((l) => s.secrets.test(l))
          .slice(0, 3),
      ).toEqual([]);
  });
});

describe('support staff', () => {
  const REASON = 'The firm asked us why a quote will not open, ticket 42';
  const call = (cookie: string, method: 'get' | 'post', path: string, why?: string) => {
    const agent = request(server());
    const r = agent[method](`/api/v1/admin/firms/${path}`)
      .set('Origin', ADMIN_ORIGIN)
      .set('Cookie', cookie);
    return why === undefined ? r : r.set('X-Action-Reason', encodeURIComponent(why));
  };
  const audits = (action: string) =>
    h.db.sql`SELECT actor_type, reason, entity_id FROM audit_log WHERE action = ${action}`;

  it('sees nothing until it says why, for a short time, and only the one firm', async () => {
    const support = await staffSession(h, 'firm-support@tatva.test', 'support');
    const second = await staffSession(h, 'firm-support-2@tatva.test', 'support');
    const ops = await staffSession(h, 'firm-ops@tatva.test', 'ops');
    const at = `${b.firm}/support-access`;
    // Off, as it is everywhere.
    await call(support, 'post', at, REASON).send({ minutes: 15 }).expect(404);
    await setFlag('lab_firm_support', true);
    await call(ops, 'post', at, REASON).send({ minutes: 15 }).expect(403);
    await call(support, 'post', at).send({ minutes: 15 }).expect(400);
    await call(support, 'post', at, 'short').send({ minutes: 15 }).expect(400);
    await call(support, 'post', at, REASON).send({ minutes: 61 }).expect(400);
    await call(support, 'post', `${randomUUID()}/support-access`, REASON)
      .send({ minutes: 15 })
      .expect(404);
    // A firm that has not allowed support reads the same as no firm, and the owner sees both.
    await call(support, 'post', at, REASON).send({ minutes: 15 }).expect(404);
    const allow = (allowed: boolean) =>
      send(b.owner, 'PUT', `/firms/${b.firm}/privacy/support`, {
        allowed,
        wording_version: FIRM_PRIVACY_WORDING,
      }).expect(200);
    await allow(true);
    const open = FirmSupportAccess.parse(
      (await call(support, 'post', at, REASON).send({ minutes: 15 }).expect(201)).body,
    );
    const res = await call(support, 'get', `${at}/${open.id}`).expect(200);
    const view = FirmSupportView.parse(res.body);
    expect(view.firm.name).toContain(b.mark);
    expect(view.jobs).toMatchObject([{ id: b.job, plans: 1, quotes: 2 }]);
    expect(res.text).not.toMatch(a.secrets);
    // Never a client, a rate or a project.
    for (const never of ['Ravi', '90000 84248', '8424882', 'Note ', 'Project ', 'Rates '])
      expect(res.text).not.toContain(never);
    // Another firm, another person of support, and another time open nothing.
    await call(support, 'get', `${a.firm}/support-access/${open.id}`).expect(404);
    await call(second, 'get', `${at}/${open.id}`).expect(404);
    await call(second, 'post', `${at}/${open.id}/end`).expect(404);
    await call(support, 'post', `${at}/${open.id}/end`).expect(204);
    await call(support, 'get', `${at}/${open.id}`).expect(404);
    const [late] = await h.db.sql<{ id: string }[]>`
      INSERT INTO firm_support_access (firm_id, staff_id, reason, created_at, expires_at)
      SELECT firm_id, staff_id, reason, now() - interval '2 hours', now() - interval '90 minutes'
        FROM firm_support_access WHERE id = ${open.id} RETURNING id`;
    await call(support, 'get', `${at}/${late!.id}`).expect(404);
    for (const action of ['firm.support_open', 'firm.support_read', 'firm.support_end'])
      expect(await audits(action)).toEqual([
        { actor_type: 'staff', reason: REASON, entity_id: b.firm },
      ]);
    // The owner reads who looked and why, and taking the yes back ends an open look at once.
    const history = FirmAccessHistory.parse(
      (await send(b.owner, 'GET', `/firms/${b.firm}/access-history`).expect(200)).body,
    );
    expect(history.data.filter((e) => e.who === 'Tatva support')).toMatchObject([
      { what: 'ended support access', reason: REASON },
      { what: 'looked at the firm for support', reason: REASON },
      { what: 'opened support access', reason: REASON },
    ]);
    const again = FirmSupportAccess.parse(
      (await call(support, 'post', at, REASON).send({ minutes: 15 }).expect(201)).body,
    );
    await call(support, 'get', `${at}/${again.id}`).expect(200);
    await allow(false);
    await call(support, 'get', `${at}/${again.id}`).expect(404);
  });
});
