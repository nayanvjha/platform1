import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import type { Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { NextFunction, Response } from 'express';
import { createTempDatabase, TEST_API_ROLE } from '@tatva/db/testing';
import { Redis } from 'ioredis';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.factory';
import type { ActorRequest } from '../src/common/access/access.guard';
import { SettingsService } from '../src/modules/settings/settings.service';
import { startRoomService } from './room-service';
import { bearer, memberFactory } from './member';

export type TempDb = Awaited<ReturnType<typeof createTempDatabase>>;

export interface Harness {
  app: NestExpressApplication;
  db: TempDb;
  valkey: Redis;
  settings: SettingsService;
  close(): Promise<void>;
}

const VALKEY_BASE = process.env.TEST_VALKEY_URL ?? 'redis://127.0.0.1:6380';

/**
 * Boots the real AppModule (plus optional test-only controllers) against a fresh migrated
 * and seeded PostgreSQL database and a dedicated Valkey logical database.
 */
export async function createHarness(
  options: {
    controllers?: Type[];
    valkeyDb?: number;
    /** The API signs in with the rights it has when deployed, not as the owner of the test database. */
    serviceLogin?: boolean;
    /** The name of the recorded answers of Tatva's room service to start beside the API. */
    rooms?: string;
  } = {},
): Promise<Harness> {
  const stopRooms = options.rooms ? await startRoomService(options.rooms) : null;
  const db = await createTempDatabase();
  const valkeyUrl = `${VALKEY_BASE}/${options.valkeyDb ?? 9}`;
  const valkey = new Redis(valkeyUrl);
  await valkey.flushdb();

  Object.assign(process.env, {
    APP_ENV: 'test',
    DATABASE_URL:
      (options.serviceLogin ?? process.env.TEST_SERVICE_LOGIN === 'on')
        ? `${db.url}?role=${TEST_API_ROLE}`
        : db.url,
    VALKEY_URL: valkeyUrl,
    LOG_LEVEL: process.env.TEST_LOG_LEVEL ?? 'silent',
    SETTINGS_CACHE_MS: '0',
    TRUST_PROXY_HOPS: '0',
    OTP_HMAC_KEY: 'k'.repeat(40),
    SMS_PROVIDER: 'dev_log',
    STAFF_SECRET_KEY: Buffer.alloc(32, 7).toString('base64'),
    // Fresh random verification keys per harness (D-P7-02); never a fixed or real key.
    VERIFICATION_ENC_KEY: randomBytes(32).toString('base64'),
    VERIFICATION_ENC_KEY_VERSION: '1',
    VERIFICATION_HMAC_KEY: randomBytes(32).toString('base64'),
    // Fresh random discovery keys per harness (D-P8-08, D-P8-24).
    DISCOVERY_CURSOR_KEY: randomBytes(32).toString('base64'),
    WEB_FORWARD_SECRET: randomBytes(32).toString('base64'),
    WEBSITE_ORIGINS: 'http://website.localhost:3001',
    PUBLIC_WEB_URL: 'http://public.localhost:3000',
    ADMIN_ORIGINS: 'http://admin.localhost:3000',
    // The SeaweedFS S3 stand-in (pnpm local:up; a container in CI).
    S3_ENDPOINT: process.env.TEST_S3_ENDPOINT ?? 'http://127.0.0.1:9002',
    S3_PUBLIC_ENDPOINT: process.env.TEST_S3_ENDPOINT ?? 'http://127.0.0.1:9002',
    S3_FORCE_PATH_STYLE: 'true',
    S3_PRIVATE_BUCKET: 'tatva-test-private',
    S3_MEDIA_BUCKET: 'tatva-test-media',
    S3_ACCESS_KEY_ID: 'tatva-local',
    S3_SECRET_ACCESS_KEY: 'test-only-s3-secret',
  });

  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.register({ controllers: options.controllers })],
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
  const probe = process.env.ACCESS_LOG ? accessProbe(app, process.env.ACCESS_LOG) : null;
  configureApp(app);
  await app.init();
  // Listen once, on 127.0.0.1 exactly (D-P8-132). Left alone, supertest calls `listen(0)` on
  // every request on all interfaces and then connects to 127.0.0.1; on macOS another local
  // process listening on 127.0.0.1 at that port takes the request (a foreign 401 or 400, or a
  // hang-up). Owning the exact address makes such a bind fail and keeps one server per file.
  await app.listen(0, '127.0.0.1');

  const harness: Harness = {
    app,
    db,
    valkey,
    settings: app.get(SettingsService),
    async close() {
      await app.close();
      await valkey.quit();
      await db.drop();
      await stopRooms?.();
    },
  };
  await probe?.ready(harness);
  return harness;
}

/**
 * QA-08 FR-2: with `ACCESS_LOG=<file>`, before the application answers a member's read, the same
 * address is asked for by two other members (a homeowner and a professional with a profile) made for
 * this purpose. Both answers are noted beside the real one (method, address, statuses and whether a
 * body held the same bytes; no body or header), for `scripts/qa/access-proof.mjs`.
 */
function accessProbe(app: NestExpressApplication, file: string) {
  let strangers: string[] = [];
  let base = '';
  app.use((req: ActorRequest & { probe?: unknown }, res: Response, next: NextFunction) => {
    const sent: Buffer[] = [];
    const end = res.end.bind(res) as (...a: unknown[]) => Response;
    res.end = ((...a: unknown[]) => {
      if (typeof a[0] === 'string' || Buffer.isBuffer(a[0])) sent.push(Buffer.from(a[0]));
      return end(...a);
    }) as Response['end'];
    const signedIn = req.headers.authorization !== undefined || req.headers.cookie !== undefined;
    const probing =
      strangers.length > 0 &&
      req.method === 'GET' &&
      signedIn &&
      req.headers['x-access-probe'] === undefined &&
      // A stream never ends, so it cannot be compared.
      !/event-stream/.test(req.headers.accept ?? '') &&
      !/\/(events|stream)(\?|$)/.test(req.originalUrl) &&
      !req.originalUrl.startsWith('/api/v1/admin');
    const asked = probing
      ? Promise.all(
          strangers.map(async (token) => {
            const answer = await fetch(`${base}${req.originalUrl}`, {
              headers: { authorization: `Bearer ${token}`, 'x-access-probe': '1' },
              signal: AbortSignal.timeout(3000),
            });
            return { s: answer.status, body: await answer.text() };
          }),
        ).catch(() => [])
      : Promise.resolve([]);
    void asked.then((others) => {
      res.on('finish', () => {
        const member = req.actor?.kind === 'user' ? req.actor.userId : null;
        if (member === null || others.length === 0) return;
        const own = Buffer.concat(sent).toString();
        appendFileSync(
          file,
          `${JSON.stringify({
            m: req.method,
            u: req.originalUrl,
            s: res.statusCode,
            others: others.map((o) => ({ s: o.s, same: o.body === own })),
          })}\n`,
        );
      });
      next();
    }, next);
  });
  return {
    async ready(h: Harness) {
      const member = memberFactory(h, '90009');
      const home = await member('Probe Homeowner', 'homeowner');
      const pro = await member('Probe Professional', 'professional');
      const [cat] = await h.db.sql<{ id: string }[]>`
        SELECT id FROM categories WHERE slug = 'carpenters'`;
      await request(h.app.getHttpServer())
        .post('/api/v1/professionals/me')
        .set(bearer(pro.token))
        .send({ primary_category_id: cat!.id })
        .expect(201);
      await h.valkey.flushdb();
      const address = h.app.getHttpServer().address() as { port: number };
      base = `http://127.0.0.1:${address.port}`;
      strangers = [home.token, pro.token];
    },
  };
}
