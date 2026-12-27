import { Inject, Injectable } from '@nestjs/common';
import {
  formatInr,
  stateCodeFromGstin,
  type QuoteProfile,
  type QuoteProfilePut,
  type RateItem,
  type RateItemCreate,
  type RateItemPatch,
  type RateLibrary,
  type RateNodeCreated,
  type RateNodePatch,
  type RateRoomCreate,
  type RateTypeCreate,
} from '@tatva/contracts';
import { screenText } from '@tatva/core';
import type { DbHandle } from '@tatva/db';
import { sql, type SQL } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { loadProfileRow, type Runner } from './priced';

/** Project types and room names only: starter rates would be invented figures (D-DQ-R6). */
const STARTER: Readonly<Record<string, readonly string[]>> = {
  'Home interiors': ['Living room', 'Kitchen', 'Bedroom', 'Bathroom'],
  'Modular kitchen': ['Kitchen'],
};

export const money = (paise: number | string) => ({
  paise: Number(paise),
  display: formatInr(Number(paise)),
});

function screen(...texts: (string | null | undefined)[]) {
  for (const t of texts) if (t && screenText(t) !== null) throw new ApiError('BLOCKED_TEXT');
}

const issue = (path: string, rule: string) =>
  new ApiError('VALIDATION_FAILED', { issues: [{ path, rule }] });

type NodeTable = 'pro_rate_project_types' | 'pro_rate_rooms';

interface NodeRow {
  id: string;
  name: string;
  sort_order: number;
  archived: boolean;
}

interface ItemRow {
  id: string;
  room_id: string;
  category: string;
  name: string;
  description: string;
  pricing_method: RateItem['pricing_method'];
  unit: RateItem['unit'];
  rate_paise: string;
  tax_treatment: RateItem['tax_treatment'];
  tax_rate_percent: string | null;
  material_spec: string;
  labour_spec: string;
  sort_order: number;
  archived: boolean;
}

/**
 * INT-04 FR-1, FR-2: the professional's business details and rate library. Every statement is
 * bound to the caller's own professional id, and someone else's id reads as not found.
 */
@Injectable()
export class QuoteLibraryService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    private readonly flags: FeatureFlagsService,
  ) {}

  async professionalId(run: Runner, actor: UserActor): Promise<string> {
    await this.flags.assertOn('quotation_studio');
    const [row] = await this.rows<{ id: string }>(
      run,
      sql`SELECT id FROM professionals WHERE user_id = ${actor.userId} AND deleted_at IS NULL`,
    );
    if (!row) throw new ApiError('NOT_FOUND');
    return row.id;
  }

  private async rows<T>(run: Runner, query: SQL): Promise<T[]> {
    return (await run.execute(query)) as T[];
  }

  async profile(actor: UserActor): Promise<QuoteProfile> {
    const pro = await this.professionalId(this.db.db, actor);
    return { profile: await loadProfileRow(this.db.db, { professional_id: pro }) };
  }

  async putProfile(actor: UserActor, body: QuoteProfilePut): Promise<QuoteProfile> {
    const pro = await this.professionalId(this.db.db, actor);
    screen(body.business_name, body.address, body.default_terms, body.payment_instructions);
    let state = body.state_code;
    if (body.gstin !== null) {
      state = stateCodeFromGstin(body.gstin);
      if (state === null) throw issue('$.gstin', 'gstin_unknown_state');
    }
    if (body.logo_file_id !== null) {
      const [mine] = await this.rows(
        this.db.db,
        sql`SELECT 1 FROM files WHERE id = ${body.logo_file_id} AND owner_user_id = ${actor.userId}
               AND purpose = 'cover' AND deleted_at IS NULL`,
      );
      if (!mine) throw issue('$.logo_file_id', 'unknown_file');
    }
    await this.db.db.execute(sql`
      INSERT INTO pro_quote_profiles (professional_id, business_name, address, state_code, gstin,
                  phone, email, logo_file_id, number_prefix, default_terms, payment_instructions)
      VALUES (${pro}, ${body.business_name}, ${body.address}, ${state}, ${body.gstin},
              ${body.phone}, ${body.email}, ${body.logo_file_id}, ${body.number_prefix},
              ${body.default_terms}, ${body.payment_instructions})
      ON CONFLICT (professional_id) DO UPDATE SET
        business_name = EXCLUDED.business_name, address = EXCLUDED.address,
        state_code = EXCLUDED.state_code, gstin = EXCLUDED.gstin, phone = EXCLUDED.phone,
        email = EXCLUDED.email, logo_file_id = EXCLUDED.logo_file_id,
        number_prefix = EXCLUDED.number_prefix, default_terms = EXCLUDED.default_terms,
        payment_instructions = EXCLUDED.payment_instructions`);
    return { profile: await loadProfileRow(this.db.db, { professional_id: pro }) };
  }

  async library(actor: UserActor): Promise<RateLibrary> {
    return this.db.db.transaction(async (tx) => {
      const pro = await this.professionalId(tx, actor);
      await this.starter(tx, pro);
      return this.libraryOf(tx, pro);
    });
  }

  /** One professional's library as it is stored. The caller has checked who may read it. */
  async libraryOf(run: Runner, pro: string): Promise<RateLibrary> {
    const types = await this.rows<NodeRow>(
      run,
      sql`SELECT id, name, sort_order, archived_at IS NOT NULL AS archived
              FROM pro_rate_project_types WHERE professional_id = ${pro}
             ORDER BY sort_order, name`,
    );
    const rooms = await this.rows<NodeRow & { project_type_id: string }>(
      run,
      sql`SELECT id, project_type_id, name, sort_order, archived_at IS NOT NULL AS archived
              FROM pro_rate_rooms WHERE professional_id = ${pro} ORDER BY sort_order, name`,
    );
    const items = await this.rows<ItemRow>(
      run,
      sql`SELECT id, room_id, category, name, description, pricing_method, unit, rate_paise,
                   tax_treatment, tax_rate_percent, material_spec, labour_spec, sort_order,
                   archived_at IS NOT NULL AS archived
              FROM pro_rate_items WHERE professional_id = ${pro} ORDER BY sort_order, name`,
    );
    return {
      project_types: types.map((t) => ({
        ...t,
        rooms: rooms
          .filter((r) => r.project_type_id === t.id)
          .map(({ project_type_id: _type, ...r }) => ({
            ...r,
            items: items
              .filter((i) => i.room_id === r.id)
              .map(({ room_id: _room, rate_paise, tax_rate_percent, ...i }) => ({
                ...i,
                rate_paise: Number(rate_paise),
                rate: money(rate_paise),
                tax_rate_percent: tax_rate_percent === null ? null : Number(tax_rate_percent),
              })),
          })),
      })),
    };
  }

  private async starter(run: Runner, pro: string): Promise<void> {
    await run.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`rate-library:${pro}`}))`);
    const [any] = await this.rows(
      run,
      sql`SELECT 1 FROM pro_rate_project_types WHERE professional_id = ${pro} LIMIT 1`,
    );
    if (any) return;
    let order = 0;
    for (const [type, rooms] of Object.entries(STARTER)) {
      const [t] = await this.rows<{ id: string }>(
        run,
        sql`INSERT INTO pro_rate_project_types (professional_id, name, sort_order)
            VALUES (${pro}, ${type}, ${order++}) RETURNING id`,
      );
      for (const [i, room] of rooms.entries()) {
        await run.execute(sql`
          INSERT INTO pro_rate_rooms (professional_id, project_type_id, name, sort_order)
          VALUES (${pro}, ${t!.id}, ${room}, ${i})`);
      }
    }
  }

  /** A second entry with the same name in the same place is refused, not merged. */
  private async unique<T>(write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (err) {
      const e = err as { code?: string; cause?: { code?: string } };
      if ((e.cause?.code ?? e.code) === '23505') throw issue('$.name', 'name_taken');
      throw err;
    }
  }

  async addType(actor: UserActor, body: RateTypeCreate): Promise<RateNodeCreated> {
    const pro = await this.professionalId(this.db.db, actor);
    screen(body.name);
    const [row] = await this.unique(() =>
      this.rows<{ id: string }>(
        this.db.db,
        sql`INSERT INTO pro_rate_project_types (professional_id, name)
            VALUES (${pro}, ${body.name}) RETURNING id`,
      ),
    );
    return { id: row!.id };
  }

  async addRoom(actor: UserActor, body: RateRoomCreate): Promise<RateNodeCreated> {
    const pro = await this.professionalId(this.db.db, actor);
    screen(body.name);
    const [row] = await this.unique(() =>
      this.rows<{ id: string }>(
        this.db.db,
        sql`INSERT INTO pro_rate_rooms (professional_id, project_type_id, name)
            SELECT professional_id, id, ${body.name} FROM pro_rate_project_types
             WHERE id = ${body.project_type_id} AND professional_id = ${pro}
            RETURNING id`,
      ),
    );
    if (!row) throw new ApiError('NOT_FOUND');
    return { id: row.id };
  }

  async patchNode(
    actor: UserActor,
    table: NodeTable,
    id: string,
    body: RateNodePatch,
  ): Promise<RateNodeCreated> {
    const pro = await this.professionalId(this.db.db, actor);
    screen(body.name);
    const [row] = await this.unique(() =>
      this.rows<{ id: string }>(
        this.db.db,
        sql`UPDATE ${sql.raw(table)}
               SET name = coalesce(${body.name ?? null}, name),
                   sort_order = coalesce(${body.sort_order ?? null}::int, sort_order),
                   archived_at = CASE ${body.archived ?? null}::boolean
                                   WHEN true THEN coalesce(archived_at, now())
                                   WHEN false THEN NULL ELSE archived_at END
             WHERE id = ${id} AND professional_id = ${pro} RETURNING id`,
      ),
    );
    if (!row) throw new ApiError('NOT_FOUND');
    return { id: row.id };
  }

  private checkItem(
    i: Pick<RateItemCreate, 'pricing_method' | 'unit' | 'tax_treatment' | 'tax_rate_percent'>,
  ) {
    if (i.pricing_method === 'area' && i.unit !== 'sq_ft' && i.unit !== 'sq_m')
      throw issue('$.unit', 'area_unit');
    if (i.pricing_method === 'lump_sum' && i.unit !== 'lot') throw issue('$.unit', 'lump_sum_unit');
    if (i.tax_rate_percent !== null && i.tax_treatment !== 'taxable')
      throw issue('$.tax_rate_percent', 'tax_rate_on_untaxed');
  }

  async addItem(actor: UserActor, body: RateItemCreate): Promise<RateNodeCreated> {
    const pro = await this.professionalId(this.db.db, actor);
    screen(body.name, body.category, body.description, body.material_spec, body.labour_spec);
    this.checkItem(body);
    const [row] = await this.rows<{ id: string }>(
      this.db.db,
      sql`INSERT INTO pro_rate_items (professional_id, room_id, category, name, description,
                   pricing_method, unit, rate_paise, tax_treatment, tax_rate_percent,
                   material_spec, labour_spec, sort_order)
          SELECT professional_id, id, ${body.category}, ${body.name}, ${body.description},
                 ${body.pricing_method}, ${body.unit}, ${body.rate_paise}::bigint,
                 ${body.tax_treatment}, ${body.tax_rate_percent}::numeric, ${body.material_spec},
                 ${body.labour_spec}, ${body.sort_order}::int
            FROM pro_rate_rooms WHERE id = ${body.room_id} AND professional_id = ${pro}
          RETURNING id`,
    );
    if (!row) throw new ApiError('NOT_FOUND');
    return { id: row.id };
  }

  async patchItem(actor: UserActor, id: string, body: RateItemPatch): Promise<RateNodeCreated> {
    return this.db.db.transaction(async (tx) => {
      const pro = await this.professionalId(tx, actor);
      const [now] = await this.rows<ItemRow>(
        tx,
        sql`SELECT id, room_id, category, name, description, pricing_method, unit, rate_paise,
                   tax_treatment, tax_rate_percent, material_spec, labour_spec, sort_order,
                   archived_at IS NOT NULL AS archived
              FROM pro_rate_items WHERE id = ${id} AND professional_id = ${pro} FOR UPDATE`,
      );
      if (!now) throw new ApiError('NOT_FOUND');
      const next = {
        ...now,
        rate_paise: Number(now.rate_paise),
        tax_rate_percent: now.tax_rate_percent === null ? null : Number(now.tax_rate_percent),
        ...body,
      };
      screen(next.name, next.category, next.description, next.material_spec, next.labour_spec);
      this.checkItem(next);
      await tx.execute(sql`
        UPDATE pro_rate_items
           SET category = ${next.category}, name = ${next.name}, description = ${next.description},
               pricing_method = ${next.pricing_method}, unit = ${next.unit},
               rate_paise = ${next.rate_paise}::bigint, tax_treatment = ${next.tax_treatment},
               tax_rate_percent = ${next.tax_rate_percent}::numeric,
               material_spec = ${next.material_spec}, labour_spec = ${next.labour_spec},
               sort_order = ${next.sort_order}::int,
               archived_at = CASE WHEN ${next.archived} THEN coalesce(archived_at, now()) END
         WHERE id = ${id} AND professional_id = ${pro}`);
      return { id };
    });
  }
}
