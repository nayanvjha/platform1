import { Inject, Injectable } from '@nestjs/common';
import {
  SINGLE_CAPTURE_KINDS,
  SITE_CAPTURE_LIMITS,
  type AddCaptureMeasurement,
  type AddCapturePhoto,
  type CaptureKind,
  type CaptureMeasurement,
  type CapturePhoto,
  type CaptureRoomSummary,
  type MeasurementState,
  type PlanRole,
  type PlanScene,
  type PutCaptureNote,
  type SiteCaptureList,
  type SiteCaptureRoom,
} from '@tatva/contracts';
import { screenText } from '@tatva/core';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import type { Runner } from '../conversations/conversation-views';
import { FilesService } from '../files/files.service';
import { firstNameOf } from '../plan-reviews/eligibility';
import { planAccess, type PlanHead, type PlanNeed } from '../plans/plan-access';
import { PlansService } from '../plans/plans.service';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import { captureState, orderMeasurements, roomSize } from './site-capture-rules';

const iso = (v: string | Date) => new Date(v).toISOString().replace(/\.\d{3}Z$/, '.000Z');

interface MeasurementRow {
  id: string;
  room_id: string;
  kind: CaptureKind;
  label: string | null;
  value_mm: number;
  source: CaptureMeasurement['method'];
  on_site_confirmed: boolean;
  state: MeasurementState;
  note: string | null;
  measurer_name: string | null;
  measured_by_user_id: string | null;
  updated_at: string | Date;
}

interface PhotoRow {
  room_id: string;
  file_id: string;
  created_at: string | Date;
}

/**
 * Design parity P2.10 (screens 106 to 111): site capture, room by room, over a home plan's own rooms
 * (`PlanScene.rooms`, tracker decision 6). The only writer of `site_capture_measurements`,
 * `site_capture_photos` and `site_capture_notes` (a test fails if any other module writes them).
 *
 * Reading needs the plan's `read` (every member, so a viewer or commenter sees the rooms view only,
 * screen 111); writing needs `write` (the owner and editors, through `planAccess`). It never changes
 * the plan, and never writes a plan length's `site_verified`: that stays the site visit submit's
 * (DS-055). Every route answers 404 while `features.plan_site_visit` is off: the same legal gate as
 * site visits, off until counsel reads the wording.
 */
@Injectable()
export class SiteCaptureService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    private readonly settings: SettingsService,
    private readonly plans: PlansService,
    private readonly files: FilesService,
  ) {}

  private get db() {
    return this.handle.db;
  }

  private async assertOn(): Promise<void> {
    await this.plans.assertOn();
    const s = await this.settings.get(SETTING.planSiteVisit.key, SETTING.planSiteVisit.schema);
    if (!s.enabled) throw new ApiError('NOT_FOUND');
  }

  private async load(runner: Runner, me: string, planId: string, need: PlanNeed, lock = false) {
    const { plan, role } = await planAccess(runner, me, planId, need, lock);
    const scene: PlanScene = PlansService.readStored(planId, plan.scene);
    return { plan, role, scene };
  }

  private sceneRoom(scene: PlanScene, roomId: string) {
    const r = scene.rooms.find((x) => x.id === roomId);
    if (!r) throw new ApiError('NOT_FOUND');
    return r;
  }

  private async ownerFirstName(runner: Runner, plan: PlanHead): Promise<string | null> {
    const [u] = (await runner.execute(
      sql`SELECT name FROM users WHERE id = ${plan.owner_user_id}`,
    )) as unknown as { name: string | null }[];
    return u?.name ? firstNameOf(u.name) : null;
  }

  private async measurementRows(runner: Runner, planId: string, roomId?: string) {
    return (await runner.execute(sql`
      SELECT m.id, m.room_id, m.kind, m.label, m.value_mm, m.source, m.on_site_confirmed, m.state,
             m.note, m.measured_by_user_id, m.updated_at, u.name AS measurer_name
        FROM site_capture_measurements m
        LEFT JOIN users u ON u.id = m.measured_by_user_id
       WHERE m.plan_id = ${planId} ${roomId === undefined ? sql`` : sql`AND m.room_id = ${roomId}`}
       ORDER BY m.created_at, m.id`)) as unknown as MeasurementRow[];
  }

  private async photoRows(runner: Runner, planId: string, roomId?: string) {
    return (await runner.execute(sql`
      SELECT ph.room_id, ph.file_id, ph.created_at
        FROM site_capture_photos ph
        JOIN files f ON f.id = ph.file_id AND f.deleted_at IS NULL
       WHERE ph.plan_id = ${planId} ${roomId === undefined ? sql`` : sql`AND ph.room_id = ${roomId}`}
       ORDER BY ph.created_at, ph.file_id`)) as unknown as PhotoRow[];
  }

  private toMeasurement(r: MeasurementRow): CaptureMeasurement {
    return {
      id: r.id,
      kind: r.kind,
      label: r.label,
      value_mm: r.value_mm,
      method: r.source,
      on_site_confirmed: r.on_site_confirmed,
      state: r.state,
      note: r.note,
      measured_by: r.measured_by_user_id && r.measurer_name ? firstNameOf(r.measurer_name) : null,
      measured_at: iso(r.updated_at),
    };
  }

  /** A photo for this reader: a short signed link, or nulls while the file is still being checked. */
  private async toPhoto(reader: string, r: PhotoRow): Promise<CapturePhoto> {
    const link = await this.files.readerLink(reader, r.file_id, 'display').catch(() => null);
    return {
      file_id: r.file_id,
      url: link?.url ?? null,
      path: link?.path ?? null,
      added_at: iso(r.created_at),
    };
  }

  private header(plan: PlanHead, role: PlanRole, ownerFirstName: string | null) {
    return {
      plan_id: plan.id,
      plan_title: plan.title,
      my_role: role,
      owner_first_name: ownerFirstName,
    };
  }

  /** Screens 106 and 111: every room of the current version, in the plan's own order. */
  async list(actor: UserActor, planId: string): Promise<SiteCaptureList> {
    await this.assertOn();
    const me = actor.userId;
    const { plan, role, scene } = await this.load(this.db, me, planId, 'read');
    const measurements = (await this.measurementRows(this.db, planId)).map((r) => ({
      room: r.room_id,
      m: this.toMeasurement(r),
    }));
    const photos = await this.photoRows(this.db, planId);
    const rooms: CaptureRoomSummary[] = [];
    for (const r of scene.rooms) {
      const mine = photos.filter((p) => p.room_id === r.id);
      const cover = mine.length ? await this.toPhoto(me, mine[mine.length - 1]!) : null;
      rooms.push({
        room_id: r.id,
        name: r.name,
        room_type: r.type,
        photo_count: mine.length,
        cover,
        ...roomSize(measurements.filter((x) => x.room === r.id).map((x) => x.m)),
      });
    }
    return {
      ...this.header(plan, role, await this.ownerFirstName(this.db, plan)),
      rooms,
    };
  }

  /** Screen 108: one room's photos, measurements and note. */
  async room(actor: UserActor, planId: string, roomId: string): Promise<SiteCaptureRoom> {
    await this.assertOn();
    return this.roomView(this.db, actor.userId, planId, roomId, 'read');
  }

  private async roomView(
    runner: Runner,
    me: string,
    planId: string,
    roomId: string,
    need: PlanNeed,
  ): Promise<SiteCaptureRoom> {
    const { plan, role, scene } = await this.load(runner, me, planId, need);
    const room = this.sceneRoom(scene, roomId);
    const measurements = orderMeasurements(
      (await this.measurementRows(runner, planId, roomId)).map((r) => this.toMeasurement(r)),
    );
    const photos = await Promise.all(
      (await this.photoRows(runner, planId, roomId)).map((p) => this.toPhoto(me, p)),
    );
    const [note] = (await runner.execute(sql`
      SELECT note FROM site_capture_notes WHERE plan_id = ${planId} AND room_id = ${roomId}`)) as unknown as {
      note: string;
    }[];
    return {
      ...this.header(plan, role, await this.ownerFirstName(runner, plan)),
      room_id: room.id,
      name: room.name,
      room_type: room.type,
      photos,
      measurements,
      note: note?.note ?? null,
      limits: { ...SITE_CAPTURE_LIMITS },
    };
  }

  /** Screen 109: one reading; length, width and height replace the earlier one. */
  async addMeasurement(
    actor: UserActor,
    planId: string,
    roomId: string,
    body: AddCaptureMeasurement,
  ): Promise<SiteCaptureRoom> {
    await this.assertOn();
    const me = actor.userId;
    if (body.note && screenText(body.note) !== null) throw new ApiError('BLOCKED_TEXT');
    if (body.label && screenText(body.label) !== null) throw new ApiError('BLOCKED_TEXT');
    const state = captureState(body.method, body.on_site_confirmed);
    const single = SINGLE_CAPTURE_KINDS.includes(body.kind);
    await this.db.transaction(async (tx) => {
      const { scene } = await this.load(tx, me, planId, 'write', true);
      this.sceneRoom(scene, roomId);
      if (!single) {
        const [n] = (await tx.execute(sql`
          SELECT count(*)::int AS n FROM site_capture_measurements
           WHERE plan_id = ${planId} AND room_id = ${roomId}`)) as unknown as { n: number }[];
        if ((n?.n ?? 0) >= SITE_CAPTURE_LIMITS.measurements_per_room)
          throw new ApiError('LIMIT_REACHED', { limit: SITE_CAPTURE_LIMITS.measurements_per_room });
      }
      const values = sql`${planId}, ${roomId}, ${body.kind}, ${body.label ?? null}, ${body.value_mm},
              ${body.method}, ${body.on_site_confirmed}, ${state}, ${body.note ?? null}, ${me}`;
      if (single)
        await tx.execute(sql`
          INSERT INTO site_capture_measurements
                 (plan_id, room_id, kind, label, value_mm, source, on_site_confirmed, state, note, measured_by_user_id)
          VALUES (${values})
          ON CONFLICT (plan_id, room_id, kind) WHERE kind IN ('length', 'width', 'height')
          DO UPDATE SET value_mm = EXCLUDED.value_mm, source = EXCLUDED.source,
                        on_site_confirmed = EXCLUDED.on_site_confirmed, state = EXCLUDED.state,
                        note = EXCLUDED.note, measured_by_user_id = EXCLUDED.measured_by_user_id,
                        updated_at = now()`);
      else
        await tx.execute(sql`
          INSERT INTO site_capture_measurements
                 (plan_id, room_id, kind, label, value_mm, source, on_site_confirmed, state, note, measured_by_user_id)
          VALUES (${values})`);
    });
    return this.roomView(this.db, me, planId, roomId, 'write');
  }

  /** Screens 108 and 110: one of the caller's own finished `site_photo` files joins the room. */
  async addPhoto(
    actor: UserActor,
    planId: string,
    roomId: string,
    body: AddCapturePhoto,
  ): Promise<SiteCaptureRoom> {
    await this.assertOn();
    const me = actor.userId;
    await this.db.transaction(async (tx) => {
      const { plan, scene } = await this.load(tx, me, planId, 'write', true);
      // A photo is its adder's own file, so it cannot stay with a firm when they leave.
      if (plan.firm_id) throw new ApiError('NOT_FOUND');
      this.sceneRoom(scene, roomId);
      const [file] = (await tx.execute(sql`
        SELECT id FROM files
         WHERE id = ${body.file_id} AND owner_user_id = ${me} AND purpose::text = 'site_photo'
           AND deleted_at IS NULL AND upload_completed_at IS NOT NULL`)) as unknown as {
        id: string;
      }[];
      if (!file)
        throw new ApiError('PLAN_SITE_MEASUREMENT_INVALID', { reason: 'photo_not_allowed' });
      const [n] = (await tx.execute(sql`
        SELECT count(*)::int AS n FROM site_capture_photos
         WHERE plan_id = ${planId} AND room_id = ${roomId}`)) as unknown as { n: number }[];
      if ((n?.n ?? 0) >= SITE_CAPTURE_LIMITS.photos_per_room)
        throw new ApiError('LIMIT_REACHED', { limit: SITE_CAPTURE_LIMITS.photos_per_room });
      await tx.execute(sql`
        INSERT INTO site_capture_photos (plan_id, room_id, file_id, added_by_user_id)
        VALUES (${planId}, ${roomId}, ${body.file_id}, ${me})
        ON CONFLICT (plan_id, room_id, file_id) DO NOTHING`);
    });
    return this.roomView(this.db, me, planId, roomId, 'write');
  }

  /** Screen 108: the room's note, set or cleared (an empty note clears it). */
  async putNote(
    actor: UserActor,
    planId: string,
    roomId: string,
    body: PutCaptureNote,
  ): Promise<SiteCaptureRoom> {
    await this.assertOn();
    const me = actor.userId;
    const note = body.note?.trim() || null;
    if (note && screenText(note) !== null) throw new ApiError('BLOCKED_TEXT');
    await this.db.transaction(async (tx) => {
      const { scene } = await this.load(tx, me, planId, 'write', true);
      this.sceneRoom(scene, roomId);
      if (note === null)
        await tx.execute(sql`
          DELETE FROM site_capture_notes WHERE plan_id = ${planId} AND room_id = ${roomId}`);
      else
        await tx.execute(sql`
          INSERT INTO site_capture_notes (plan_id, room_id, note, updated_by_user_id)
          VALUES (${planId}, ${roomId}, ${note}, ${me})
          ON CONFLICT (plan_id, room_id)
          DO UPDATE SET note = EXCLUDED.note, updated_by_user_id = EXCLUDED.updated_by_user_id,
                        updated_at = now()`);
    });
    return this.roomView(this.db, me, planId, roomId, 'write');
  }
}
